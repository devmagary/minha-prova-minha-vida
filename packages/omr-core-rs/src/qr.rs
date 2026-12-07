use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use hmac::{Hmac, Mac};
use image::{imageops::FilterType, GrayImage};
use sha2::Sha256;

pub const QR_PREFIX: &str = "MPMV1:";
pub const QR_PREFIX_V2: &str = "MPMV2:";

type HmacSha256 = Hmac<Sha256>;

fn percent_decode(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("invalid_payload".to_string());
            }
            let hex_str = std::str::from_utf8(&bytes[i + 1..i + 3])
                .map_err(|_| "invalid_payload".to_string())?;
            let val = u8::from_str_radix(hex_str, 16)
                .map_err(|_| "invalid_payload".to_string())?;
            out.push(val);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "invalid_payload".to_string())
}

fn parse_mpmv2_body(body: &str) -> Result<serde_json::Value, String> {
    let (meta_str, q_stream) = body
        .split_once('|')
        .filter(|(m, _)| !m.is_empty())
        .ok_or_else(|| "invalid_payload".to_string())?;

    let meta_parts: Vec<&str> = meta_str.split(';').collect();
    if meta_parts.len() != 6 && meta_parts.len() != 9 {
        return Err("invalid_payload".to_string());
    }

    let jc = percent_decode(meta_parts[0])?;
    if jc.is_empty() {
        return Err("invalid_schema".to_string());
    }
    let vi: u64 = meta_parts[1].parse().map_err(|_| "invalid_payload".to_string())?;
    let vc = if meta_parts[2].is_empty() {
        format!("{jc}.{vi}")
    } else {
        percent_decode(meta_parts[2])?
    };
    if vc.is_empty() {
        return Err("invalid_schema".to_string());
    }
    let tfm = meta_parts[3];
    if tfm != "p" && tfm != "a" {
        return Err("invalid_schema".to_string());
    }
    let dn: u64 = meta_parts[4].parse().map_err(|_| "invalid_payload".to_string())?;
    let dp: u64 = meta_parts[5].parse().map_err(|_| "invalid_payload".to_string())?;

    let mut q_arr: Vec<serde_json::Value> = Vec::new();
    let bytes = q_stream.as_bytes();
    let mut i = 0usize;
    let mut next_order: u64 = 1;

    while i < bytes.len() {
        let b = bytes[i];
        if (b'0'..=b'7').contains(&b) {
            let k_val = (b - b'0') as u64;
            q_arr.push(serde_json::json!({
                "o": next_order,
                "t": "mc",
                "pc": dp,
                "k": k_val,
                "n": dn,
            }));
            next_order += 1;
            i += 1;
            continue;
        }
        if b == b'_' {
            q_arr.push(serde_json::json!({
                "o": next_order,
                "t": "mc",
                "pc": dp,
                "k": serde_json::Value::Null,
                "n": dn,
            }));
            next_order += 1;
            i += 1;
            continue;
        }
        if b == b'(' {
            let rel_end = q_stream[i + 1..]
                .find(')')
                .ok_or_else(|| "invalid_payload".to_string())?;
            let inner = &q_stream[i + 1..i + 1 + rel_end];
            i = i + 1 + rel_end + 1;

            if inner == "d" {
                q_arr.push(serde_json::json!({
                    "o": next_order,
                    "t": "open",
                    "pc": dp,
                    "k": serde_json::Value::Null,
                    "n": 0,
                }));
                next_order += 1;
                continue;
            }
            if let Some(rest) = inner.strip_prefix("d:") {
                let parts: Vec<&str> = rest.split(':').collect();
                if parts.is_empty() || parts.len() > 2 {
                    return Err("invalid_payload".to_string());
                }
                let pc = if parts[0].is_empty() {
                    dp
                } else {
                    parts[0].parse().map_err(|_| "invalid_payload".to_string())?
                };
                let o = if parts.len() > 1 && !parts[1].is_empty() {
                    parts[1].parse().map_err(|_| "invalid_payload".to_string())?
                } else {
                    next_order
                };
                if o == 0 {
                    return Err("invalid_schema".to_string());
                }
                q_arr.push(serde_json::json!({
                    "o": o,
                    "t": "open",
                    "pc": pc,
                    "k": serde_json::Value::Null,
                    "n": 0,
                }));
                next_order = o + 1;
                continue;
            }
            if let Some(rest) = inner.strip_prefix("m:") {
                let parts: Vec<&str> = rest.split(':').collect();
                if parts.len() < 3 || parts.len() > 4 {
                    return Err("invalid_payload".to_string());
                }
                let n = if parts[0].is_empty() {
                    dn
                } else {
                    parts[0].parse().map_err(|_| "invalid_payload".to_string())?
                };
                let pc = if parts[1].is_empty() {
                    dp
                } else {
                    parts[1].parse().map_err(|_| "invalid_payload".to_string())?
                };
                let k = if parts[2].is_empty() {
                    serde_json::Value::Null
                } else {
                    let kv: u64 = parts[2].parse().map_err(|_| "invalid_payload".to_string())?;
                    serde_json::Value::from(kv)
                };
                let o = if parts.len() > 3 && !parts[3].is_empty() {
                    parts[3].parse().map_err(|_| "invalid_payload".to_string())?
                } else {
                    next_order
                };
                if o == 0 {
                    return Err("invalid_schema".to_string());
                }
                q_arr.push(serde_json::json!({
                    "o": o,
                    "t": "mc",
                    "pc": pc,
                    "k": k,
                    "n": n,
                }));
                next_order = o + 1;
                continue;
            }
            if let Some(rest) = inner.strip_prefix("t:") {
                let parts: Vec<&str> = rest.split(':').collect();
                if parts.is_empty() || parts.len() > 4 {
                    return Err("invalid_payload".to_string());
                }
                let mut k_arr: Vec<u8> = Vec::with_capacity(parts[0].len());
                for ch in parts[0].bytes() {
                    match ch {
                        b'1' => k_arr.push(1),
                        b'0' => k_arr.push(0),
                        _ => return Err("invalid_payload".to_string()),
                    }
                }
                let pc = if parts.len() > 1 && !parts[1].is_empty() {
                    parts[1].parse().map_err(|_| "invalid_payload".to_string())?
                } else {
                    dp
                };
                let o = if parts.len() > 2 && !parts[2].is_empty() {
                    parts[2].parse().map_err(|_| "invalid_payload".to_string())?
                } else {
                    next_order
                };
                let explicit_n = if parts.len() > 3 && !parts[3].is_empty() {
                    parts[3].parse().map_err(|_| "invalid_payload".to_string())?
                } else {
                    k_arr.len() as u64
                };
                if o == 0 {
                    return Err("invalid_schema".to_string());
                }
                q_arr.push(serde_json::json!({
                    "o": o,
                    "t": "tf",
                    "pc": pc,
                    "k": k_arr,
                    "n": explicit_n,
                }));
                next_order = o + 1;
                continue;
            }
            return Err("invalid_payload".to_string());
        }
        return Err("invalid_payload".to_string());
    }

    let mut obj = serde_json::Map::new();
    obj.insert("v".to_string(), serde_json::Value::from(1));
    obj.insert("jc".to_string(), serde_json::Value::from(jc));
    obj.insert("vi".to_string(), serde_json::Value::from(vi));
    obj.insert("vc".to_string(), serde_json::Value::from(vc));
    if meta_parts.len() == 9 {
        let st_id = percent_decode(meta_parts[6])?;
        let st_code = percent_decode(meta_parts[7])?;
        let st_name = percent_decode(meta_parts[8])?;
        obj.insert(
            "st".to_string(),
            serde_json::json!({
                "id": st_id,
                "code": st_code,
                "name": st_name,
            }),
        );
    }
    obj.insert("tfm".to_string(), serde_json::Value::from(tfm));
    obj.insert("q".to_string(), serde_json::Value::Array(q_arr));

    Ok(serde_json::Value::Object(obj))
}

fn base64url_decode(s: &str) -> Result<Vec<u8>, String> {
    let trimmed = s.trim_end_matches('=');
    URL_SAFE_NO_PAD
        .decode(trimmed.as_bytes())
        .map_err(|_| "invalid_base64".to_string())
}

pub fn verify_qr_payload(
    raw: &str,
    secret: Option<&str>,
) -> (bool, Option<serde_json::Value>, Option<String>) {
    let (is_v2, rest) = if let Some(r) = raw.strip_prefix(QR_PREFIX_V2) {
        (true, r)
    } else if let Some(r) = raw.strip_prefix(QR_PREFIX) {
        (false, r)
    } else {
        return (false, None, Some("invalid_prefix".to_string()));
    };
    let Some((body_str, sig)) = rest.rsplit_once('.') else {
        return (false, None, Some("malformed_token".to_string()));
    };

    if let Some(sec) = secret.filter(|s| !s.is_empty()) {
        let Ok(mut mac) = HmacSha256::new_from_slice(sec.as_bytes()) else {
            return (false, None, Some("hmac_init_error".to_string()));
        };
        mac.update(body_str.as_bytes());
        let expected_full = hex::encode(mac.finalize().into_bytes());
        let expected = &expected_full[..24];
        if !constant_time_eq(sig.as_bytes(), expected.as_bytes()) {
            return (false, None, Some("invalid_signature".to_string()));
        }
    }

    if is_v2 {
        return match parse_mpmv2_body(body_str) {
            Ok(val) => (true, Some(val), None),
            Err(reason) => (false, None, Some(reason)),
        };
    }

    let Ok(bytes) = base64url_decode(body_str) else {
        return (false, None, Some("invalid_payload".to_string()));
    };
    let Ok(text) = String::from_utf8(bytes) else {
        return (false, None, Some("invalid_payload".to_string()));
    };
    match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(val) if val.is_object() => (true, Some(val), None),
        Ok(_) => (false, None, Some("invalid_json".to_string())),
        Err(_) => (false, None, Some("invalid_payload".to_string())),
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn try_decode_gray(img: &GrayImage, scale: f32, ox: f32, oy: f32) -> Option<(String, [[f32; 2]; 4])> {
    let w = img.width() as usize;
    let h = img.height() as usize;
    let raw = img.as_raw();
    let mut prepared = rqrr::PreparedImage::prepare_from_greyscale(w, h, |x, y| raw[y * w + x]);
    let grids = prepared.detect_grids();
    for grid in grids {
        let bounds = grid.bounds;
        if let Ok((_meta, content)) = grid.decode() {
            if !content.is_empty() {
                let quad = [
                    [bounds[0].x as f32 / scale + ox, bounds[0].y as f32 / scale + oy],
                    [bounds[1].x as f32 / scale + ox, bounds[1].y as f32 / scale + oy],
                    [bounds[2].x as f32 / scale + ox, bounds[2].y as f32 / scale + oy],
                    [bounds[3].x as f32 / scale + ox, bounds[3].y as f32 / scale + oy],
                ];
                return Some((content, quad));
            }
        }
    }
    None
}

/// Equalizacao local por blocos / CLAHE leve para fotos com sombra desigual.
pub(crate) fn enhance_contrast_clahe(gray: &GrayImage) -> GrayImage {
    let (w, h) = gray.dimensions();
    let raw = gray.as_raw();
    let grid_x = 8u32;
    let grid_y = 8u32;
    let tile_w = (w / grid_x).max(1);
    let tile_h = (h / grid_y).max(1);

    let mut cdfs = vec![[0u8; 256]; (grid_x * grid_y) as usize];
    for gy in 0..grid_y {
        for gx in 0..grid_x {
            let x0 = gx * tile_w;
            let y0 = gy * tile_h;
            let x1 = if gx + 1 == grid_x { w } else { (gx + 1) * tile_w };
            let y1 = if gy + 1 == grid_y { h } else { (gy + 1) * tile_h };
            let mut hist = [0u32; 256];
            let count = ((x1 - x0) * (y1 - y0)).max(1);
            for y in y0..y1 {
                let row_off = (y * w) as usize;
                for x in x0..x1 {
                    hist[raw[row_off + x as usize] as usize] += 1;
                }
            }
            // Clip limit ~ 2.5 * mean
            let clip = ((count as f32) / 256.0 * 2.5).ceil().max(1.0) as u32;
            let mut excess = 0u32;
            for bin in &mut hist {
                if *bin > clip {
                    excess += *bin - clip;
                    *bin = clip;
                }
            }
            let redist = excess / 256;
            for bin in &mut hist {
                *bin += redist;
            }
            let total: u32 = hist.iter().sum();
            let mut cum = 0u32;
            let mut lut = [0u8; 256];
            for i in 0..256 {
                cum += hist[i];
                lut[i] = ((cum as f64 * 255.0) / (total.max(1) as f64)).round() as u8;
            }
            cdfs[(gy * grid_x + gx) as usize] = lut;
        }
    }

    let mut out = vec![0u8; (w * h) as usize];
    for y in 0..h {
        let ty_f = ((y as f32 + 0.5) / tile_h as f32) - 0.5;
        let gy0 = (ty_f.floor().max(0.0) as u32).min(grid_y - 1);
        let gy1 = (gy0 + 1).min(grid_y - 1);
        let wy = (ty_f - gy0 as f32).clamp(0.0, 1.0);
        let row_off = (y * w) as usize;
        for x in 0..w {
            let tx_f = ((x as f32 + 0.5) / tile_w as f32) - 0.5;
            let gx0 = (tx_f.floor().max(0.0) as u32).min(grid_x - 1);
            let gx1 = (gx0 + 1).min(grid_x - 1);
            let wx = (tx_f - gx0 as f32).clamp(0.0, 1.0);
            let p = raw[row_off + x as usize] as usize;
            let v00 = cdfs[(gy0 * grid_x + gx0) as usize][p] as f32;
            let v10 = cdfs[(gy0 * grid_x + gx1) as usize][p] as f32;
            let v01 = cdfs[(gy1 * grid_x + gx0) as usize][p] as f32;
            let v11 = cdfs[(gy1 * grid_x + gx1) as usize][p] as f32;
            let top = v00 * (1.0 - wx) + v10 * wx;
            let bot = v01 * (1.0 - wx) + v11 * wx;
            out[row_off + x as usize] = (top * (1.0 - wy) + bot * wy).round().clamp(0.0, 255.0) as u8;
        }
    }

    GrayImage::from_raw(w, h, out).expect("CLAHE output buffer mismatch")
}

fn smooth_3x3(gray: &GrayImage) -> GrayImage {
    let (w, h) = gray.dimensions();
    if w < 3 || h < 3 {
        return gray.clone();
    }
    let raw = gray.as_raw();
    let mut out = raw.clone();
    let wi = w as usize;
    for y in 1..(h as usize - 1) {
        let r0 = (y - 1) * wi;
        let r1 = y * wi;
        let r2 = (y + 1) * wi;
        for x in 1..(wi - 1) {
            let sum = raw[r0 + x - 1] as u32
                + 2 * raw[r0 + x] as u32
                + raw[r0 + x + 1] as u32
                + 2 * raw[r1 + x - 1] as u32
                + 4 * raw[r1 + x] as u32
                + 2 * raw[r1 + x + 1] as u32
                + raw[r2 + x - 1] as u32
                + 2 * raw[r2 + x] as u32
                + raw[r2 + x + 1] as u32;
            out[r1 + x] = (sum / 16) as u8;
        }
    }
    GrayImage::from_raw(w, h, out).expect("smooth_3x3 mismatch")
}

fn binarize_for_qr(gray: &GrayImage, radius: i32, c_offset: f32) -> GrayImage {
    let inv = crate::fiducials::adaptive_threshold_inv(gray, radius, c_offset);
    let out: Vec<u8> = inv.as_raw().iter().map(|&p| if p > 0 { 0 } else { 255 }).collect();
    GrayImage::from_raw(gray.width(), gray.height(), out).expect("qr binarize mismatch")
}

fn otsu_for_qr(gray: &GrayImage) -> GrayImage {
    let t = crate::fiducials::otsu_threshold_u8(gray);
    let out: Vec<u8> = gray.as_raw().iter().map(|&p| if p <= t { 0 } else { 255 }).collect();
    GrayImage::from_raw(gray.width(), gray.height(), out).expect("qr otsu mismatch")
}

fn rotate_gray_nearest(gray: &GrayImage, deg: f32) -> GrayImage {
    let (w, h) = gray.dimensions();
    let rad = deg.to_radians();
    let cos_a = rad.cos();
    let sin_a = rad.sin();
    let cx = w as f32 * 0.5;
    let cy = h as f32 * 0.5;
    let raw = gray.as_raw();
    let mut out = vec![255u8; (w * h) as usize];
    for y in 0..h {
        let dy = y as f32 - cy;
        let row_off = (y * w) as usize;
        for x in 0..w {
            let dx = x as f32 - cx;
            let sx = (cx + dx * cos_a + dy * sin_a).round() as i32;
            let sy = (cy - dx * sin_a + dy * cos_a).round() as i32;
            if sx >= 0 && sy >= 0 && sx < w as i32 && sy < h as i32 {
                out[row_off + x as usize] = raw[(sy as usize) * (w as usize) + (sx as usize)];
            }
        }
    }
    GrayImage::from_raw(w, h, out).expect("rotate_gray mismatch")
}

fn unrotate_quad(quad: [[f32; 2]; 4], w: u32, h: u32, deg: f32) -> [[f32; 2]; 4] {
    let rad = deg.to_radians();
    let cos_a = rad.cos();
    let sin_a = rad.sin();
    let cx = w as f32 * 0.5;
    let cy = h as f32 * 0.5;
    let mut out = [[0.0f32; 2]; 4];
    for i in 0..4 {
        let dx = quad[i][0] - cx;
        let dy = quad[i][1] - cy;
        out[i][0] = cx + dx * cos_a + dy * sin_a;
        out[i][1] = cy - dx * sin_a + dy * cos_a;
    }
    out
}

fn median_3x3(gray: &GrayImage) -> GrayImage {
    let (w, h) = gray.dimensions();
    if w < 3 || h < 3 {
        return gray.clone();
    }
    let raw = gray.as_raw();
    let mut out = raw.clone();
    let wi = w as usize;
    for y in 1..(h as usize - 1) {
        let r0 = (y - 1) * wi;
        let r1 = y * wi;
        let r2 = (y + 1) * wi;
        for x in 1..(wi - 1) {
            let mut win = [
                raw[r0 + x - 1], raw[r0 + x], raw[r0 + x + 1],
                raw[r1 + x - 1], raw[r1 + x], raw[r1 + x + 1],
                raw[r2 + x - 1], raw[r2 + x], raw[r2 + x + 1],
            ];
            win.sort_unstable();
            out[r1 + x] = win[4];
        }
    }
    GrayImage::from_raw(w, h, out).expect("median_3x3 mismatch")
}

/// Detecta e decodifica o QR Code em multiplas passagens ordenadas por menor latencia para bater SLAs no WASM.
pub fn detect_qr_code(gray: &GrayImage) -> Option<(String, [[f32; 2]; 4])> {
    let (w, h) = gray.dimensions();

    // 1) Grayscale original
    if let Some(hit) = try_decode_gray(gray, 1.0, 0.0, 0.0) {
        return Some(hit);
    }

    // 2) Downscale rapido 0.65x (grayscale + Otsu) em imagens >= 800px
    if w >= 800 && h >= 800 {
        let scale = 0.65f32;
        let dw = ((w as f32) * scale).round() as u32;
        let dh = ((h as f32) * scale).round() as u32;
        let down = image::imageops::resize(gray, dw, dh, FilterType::Triangle);
        if let Some(hit) = try_decode_gray(&down, scale, 0.0, 0.0) {
            return Some(hit);
        }
        let down_otsu = otsu_for_qr(&down);
        if let Some(hit) = try_decode_gray(&down_otsu, scale, 0.0, 0.0) {
            return Some(hit);
        }
    }

    // 3) Suavizacao 3x3 + upscale 1.5x no quadrante superior-esquerdo (muito rapido, captura QR denso V1)
    let smooth = smooth_3x3(gray);
    if let Some(hit) = try_decode_gray(&smooth, 1.0, 0.0, 0.0) {
        return Some(hit);
    }
    let tl_w = ((w as f32 * 0.60) as u32).max(1).min(w);
    let tl_h = ((h as f32 * 0.60) as u32).max(1).min(h);
    let tl_sub = image::imageops::crop_imm(&smooth, 0, 0, tl_w, tl_h).to_image();
    let tl_up = image::imageops::resize(
        &tl_sub,
        ((tl_w as f32) * 1.5) as u32,
        ((tl_h as f32) * 1.5) as u32,
        FilterType::Triangle,
    );
    if let Some(hit) = try_decode_gray(&tl_up, 1.5, 0.0, 0.0) {
        return Some(hit);
    }
    let tl45_w = ((w as f32 * 0.45) as u32).max(1).min(w);
    let tl45_h = ((h as f32 * 0.45) as u32).max(1).min(h);
    let tl45_sub = image::imageops::crop_imm(&smooth, 0, 0, tl45_w, tl45_h).to_image();
    let tl45_up = image::imageops::resize(
        &tl45_sub,
        ((tl45_w as f32) * 2.0) as u32,
        ((tl45_h as f32) * 2.0) as u32,
        FilterType::Triangle,
    );
    if let Some(hit) = try_decode_gray(&tl45_up, 2.0, 0.0, 0.0) {
        return Some(hit);
    }

    // 4) Rotacao rapida +-3.0 graus sobre downscale 0.55x (captura cartoes inclinados em < 80ms)
    let rot_scale = if w >= 900 && h >= 900 { 0.55f32 } else { 0.85f32 };
    let rw = ((w as f32) * rot_scale).round().max(1.0) as u32;
    let rh = ((h as f32) * rot_scale).round().max(1.0) as u32;
    let rot_base = image::imageops::resize(&smooth, rw, rh, FilterType::Triangle);
    for deg in [-3.0f32, 3.0f32] {
        let rot = rotate_gray_nearest(&rot_base, deg);
        if let Some((txt, quad)) = try_decode_gray(&rot, 1.0, 0.0, 0.0) {
            let orig_quad = unrotate_quad(quad, rw, rh, deg);
            return Some((
                txt,
                [
                    [orig_quad[0][0] / rot_scale, orig_quad[0][1] / rot_scale],
                    [orig_quad[1][0] / rot_scale, orig_quad[1][1] / rot_scale],
                    [orig_quad[2][0] / rot_scale, orig_quad[2][1] / rot_scale],
                    [orig_quad[3][0] / rot_scale, orig_quad[3][1] / rot_scale],
                ],
            ));
        }
        let rot_otsu = otsu_for_qr(&rot);
        if let Some((txt, quad)) = try_decode_gray(&rot_otsu, 1.0, 0.0, 0.0) {
            let orig_quad = unrotate_quad(quad, rw, rh, deg);
            return Some((
                txt,
                [
                    [orig_quad[0][0] / rot_scale, orig_quad[0][1] / rot_scale],
                    [orig_quad[1][0] / rot_scale, orig_quad[1][1] / rot_scale],
                    [orig_quad[2][0] / rot_scale, orig_quad[2][1] / rot_scale],
                    [orig_quad[3][0] / rot_scale, orig_quad[3][1] / rot_scale],
                ],
            ));
        }
    }

    // 5) CLAHE sobre 0.75x + CLAHE no quadrante superior-esquerdo com upscale 1.5x (lowlight / sombra)
    if w >= 900 && h >= 900 {
        let cs = 0.75f32;
        let cw = ((w as f32) * cs).round() as u32;
        let ch = ((h as f32) * cs).round() as u32;
        let down75 = image::imageops::resize(&smooth, cw, ch, FilterType::Triangle);
        let clahe75 = enhance_contrast_clahe(&down75);
        if let Some(hit) = try_decode_gray(&clahe75, cs, 0.0, 0.0) {
            return Some(hit);
        }
    }
    let tl_clahe = enhance_contrast_clahe(&tl_sub);
    if let Some(hit) = try_decode_gray(&tl_clahe, 1.0, 0.0, 0.0) {
        return Some(hit);
    }
    let tl_clahe_up = image::imageops::resize(
        &tl_clahe,
        ((tl_w as f32) * 1.5) as u32,
        ((tl_h as f32) * 1.5) as u32,
        FilterType::Triangle,
    );
    if let Some(hit) = try_decode_gray(&tl_clahe_up, 1.5, 0.0, 0.0) {
        return Some(hit);
    }

    // 6) Demais quadrantes (cartoes 2/4 por folha) + CLAHE full-res + rotacoes adicionais
    let crops = [
        (0, (h as f32 * 0.35) as u32, (w as f32 * 0.65) as u32, h),
        ((w as f32 * 0.35) as u32, 0, w, (h as f32 * 0.65) as u32),
        ((w as f32 * 0.35) as u32, (h as f32 * 0.35) as u32, w, h),
    ];
    for (x0, y0, x1, y1) in crops {
        if x1 <= x0 || y1 <= y0 {
            continue;
        }
        let cw = x1 - x0;
        let ch = y1 - y0;
        let sub = image::imageops::crop_imm(&smooth, x0, y0, cw, ch).to_image();
        let sub_clahe = enhance_contrast_clahe(&sub);
        if let Some(hit) = try_decode_gray(&sub_clahe, 1.0, x0 as f32, y0 as f32) {
            return Some(hit);
        }
        let sub_up = image::imageops::resize(
            &sub_clahe,
            ((cw as f32) * 1.5) as u32,
            ((ch as f32) * 1.5) as u32,
            FilterType::Triangle,
        );
        if let Some(hit) = try_decode_gray(&sub_up, 1.5, x0 as f32, y0 as f32) {
            return Some(hit);
        }
    }

    let clahe = enhance_contrast_clahe(&smooth);
    if let Some(hit) = try_decode_gray(&clahe, 1.0, 0.0, 0.0) {
        return Some(hit);
    }
    let med = median_3x3(gray);
    for (radius, c_off) in [(22, 14.0), (16, 12.0)] {
        let bin = binarize_for_qr(&med, radius, c_off);
        if let Some(hit) = try_decode_gray(&bin, 1.0, 0.0, 0.0) {
            return Some(hit);
        }
    }

    for deg in [-5.0f32, 5.0f32, -2.0f32, 2.0f32] {
        let rot = rotate_gray_nearest(&rot_base, deg);
        let rot_otsu = otsu_for_qr(&rot);
        if let Some((txt, quad)) = try_decode_gray(&rot_otsu, 1.0, 0.0, 0.0) {
            let orig_quad = unrotate_quad(quad, rw, rh, deg);
            return Some((
                txt,
                [
                    [orig_quad[0][0] / rot_scale, orig_quad[0][1] / rot_scale],
                    [orig_quad[1][0] / rot_scale, orig_quad[1][1] / rot_scale],
                    [orig_quad[2][0] / rot_scale, orig_quad[2][1] / rot_scale],
                    [orig_quad[3][0] / rot_scale, orig_quad[3][1] / rot_scale],
                ],
            ));
        }
    }

    None
}
