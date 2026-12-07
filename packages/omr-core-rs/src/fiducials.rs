use image::{GrayImage, Luma, RgbImage};
use imageproc::region_labelling::{connected_components, Connectivity};

use crate::geometry::OmrLayoutSpec;

#[derive(Debug, Clone)]
pub struct SquareCandidate {
    pub cx: f32,
    pub cy: f32,
    pub area: f32,
    pub rectangularity: f32,
    pub aspect: f32,
    pub mean_gray: f32,
}

pub(crate) fn otsu_threshold_u8(gray: &GrayImage) -> u8 {
    let mut hist = [0u32; 256];
    let raw = gray.as_raw();
    for &p in raw {
        hist[p as usize] += 1;
    }
    let total = raw.len() as f64;
    if total == 0.0 {
        return 128;
    }
    let mut sum_all = 0.0f64;
    for (i, &c) in hist.iter().enumerate() {
        sum_all += (i as f64) * (c as f64);
    }
    let mut sum_bg = 0.0f64;
    let mut w_bg = 0.0f64;
    let mut max_var = -1.0f64;
    let mut best = 128u8;
    for (t, &c) in hist.iter().enumerate() {
        w_bg += c as f64;
        if w_bg == 0.0 {
            continue;
        }
        let w_fg = total - w_bg;
        if w_fg == 0.0 {
            break;
        }
        sum_bg += (t as f64) * (c as f64);
        let m_bg = sum_bg / w_bg;
        let m_fg = (sum_all - sum_bg) / w_fg;
        let diff = m_bg - m_fg;
        let var_between = w_bg * w_fg * diff * diff;
        if var_between > max_var {
            max_var = var_between;
            best = t as u8;
        }
    }
    best
}

pub(crate) fn adaptive_threshold_inv(gray: &GrayImage, radius: i32, c_offset: f32) -> GrayImage {
    let w = gray.width() as usize;
    let h = gray.height() as usize;
    let raw = gray.as_raw();

    // Imagem integral 1-indexada (h+1) x (w+1)
    let iw = w + 1;
    let mut integral = vec![0u64; iw * (h + 1)];
    for y in 0..h {
        let mut row_sum = 0u64;
        let src_off = y * w;
        let prev_off = y * iw;
        let cur_off = (y + 1) * iw;
        for x in 0..w {
            row_sum += raw[src_off + x] as u64;
            integral[cur_off + x + 1] = integral[prev_off + x + 1] + row_sum;
        }
    }

    let mut out = vec![0u8; w * h];
    let wi = w as i32;
    let hi = h as i32;
    for y in 0..hi {
        let y0 = (y - radius).max(0) as usize;
        let y1 = (y + radius + 1).min(hi) as usize;
        let row_off = (y as usize) * w;
        for x in 0..wi {
            let x0 = (x - radius).max(0) as usize;
            let x1 = (x + radius + 1).min(wi) as usize;
            let area = ((y1 - y0) * (x1 - x0)).max(1) as f32;
            let sum = integral[y1 * iw + x1] + integral[y0 * iw + x0]
                - integral[y0 * iw + x1]
                - integral[y1 * iw + x0];
            let local_mean = (sum as f32) / area;
            let px = raw[row_off + x as usize] as f32;
            if px < local_mean - c_offset {
                out[row_off + x as usize] = 255;
            }
        }
    }

    GrayImage::from_raw(gray.width(), gray.height(), out).expect("adaptive buffer mismatch")
}

fn binary_otsu_inv(gray: &GrayImage) -> GrayImage {
    let thresh = otsu_threshold_u8(gray);
    let out: Vec<u8> = gray
        .as_raw()
        .iter()
        .map(|&p| if p <= thresh { 255 } else { 0 })
        .collect();
    GrayImage::from_raw(gray.width(), gray.height(), out).expect("otsu buffer mismatch")
}

fn dist2(a: [f32; 2], b: [f32; 2]) -> f32 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    dx * dx + dy * dy
}

fn norm(v: [f32; 2]) -> f32 {
    (v[0] * v[0] + v[1] * v[1]).sqrt()
}

fn point_in_expanded_quad(pt: [f32; 2], quad: &[[f32; 2]; 4], margin_ratio: f32) -> bool {
    let cx = (quad[0][0] + quad[1][0] + quad[2][0] + quad[3][0]) * 0.25;
    let cy = (quad[0][1] + quad[1][1] + quad[2][1] + quad[3][1]) * 0.25;
    let scale = 1.0 + margin_ratio;
    let poly: [[f32; 2]; 4] = [
        [cx + (quad[0][0] - cx) * scale, cy + (quad[0][1] - cy) * scale],
        [cx + (quad[1][0] - cx) * scale, cy + (quad[1][1] - cy) * scale],
        [cx + (quad[2][0] - cx) * scale, cy + (quad[2][1] - cy) * scale],
        [cx + (quad[3][0] - cx) * scale, cy + (quad[3][1] - cy) * scale],
    ];
    let mut inside = false;
    let mut j = 3;
    for i in 0..4 {
        let xi = poly[i][0];
        let yi = poly[i][1];
        let xj = poly[j][0];
        let yj = poly[j][1];
        let intersect = ((yi > pt[1]) != (yj > pt[1]))
            && (pt[0] < (xj - xi) * (pt[1] - yi) / ((yj - yi) + 1e-9) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

#[derive(Clone)]
struct CompStats {
    area: u32,
    min_x: u32,
    min_y: u32,
    max_x: u32,
    max_y: u32,
    sum_x: f64,
    sum_y: f64,
    sum_gray: f64,
}

pub fn detect_fiducial_quad(
    gray: &GrayImage,
    spec: &OmrLayoutSpec,
    qr_quad: Option<&[[f32; 2]; 4]>,
) -> Option<[[f32; 2]; 4]> {
    let adaptive = adaptive_threshold_inv(gray, 17, 9.0);
    let mut candidates = collect_square_candidates_from_binary(gray, &adaptive, qr_quad, Vec::new());
    if let Some(quad) = select_fiducial_quad(&candidates, spec, qr_quad) {
        return Some(quad);
    }

    let otsu = binary_otsu_inv(gray);
    candidates = collect_square_candidates_from_binary(gray, &otsu, qr_quad, candidates);
    select_fiducial_quad(&candidates, spec, qr_quad)
}

pub fn collect_square_candidates(
    gray: &GrayImage,
    qr_quad: Option<&[[f32; 2]; 4]>,
) -> Vec<SquareCandidate> {
    let adaptive = adaptive_threshold_inv(gray, 17, 9.0);
    let cands = collect_square_candidates_from_binary(gray, &adaptive, qr_quad, Vec::new());
    let otsu = binary_otsu_inv(gray);
    collect_square_candidates_from_binary(gray, &otsu, qr_quad, cands)
}

fn collect_square_candidates_from_binary(
    gray: &GrayImage,
    binary: &GrayImage,
    qr_quad: Option<&[[f32; 2]; 4]>,
    mut candidates: Vec<SquareCandidate>,
) -> Vec<SquareCandidate> {
    let (w, h) = gray.dimensions();
    let min_dim = w.min(h) as f32;
    let min_area = (min_dim * 0.004).powi(2).max(18.0);
    let max_area = (min_dim * 0.12).powi(2);

    let qr_expected_fid_area: Option<f32> = qr_quad.map(|q| {
        let qr_w = norm([q[1][0] - q[0][0], q[1][1] - q[0][1]]);
        let qr_h = norm([q[3][0] - q[0][0], q[3][1] - q[0][1]]);
        let qr_side = (qr_w + qr_h) * 0.5;
        let est_fid_side = qr_side * (5.0 / 26.5);
        est_fid_side * est_fid_side
    });

    let gray_raw = gray.as_raw();

    for binary in [binary] {
        let labeled = connected_components(binary, Connectivity::Eight, Luma([0u8]));
        let lbl_raw = labeled.as_raw();
        let max_lbl = *lbl_raw.iter().max().unwrap_or(&0) as usize;
        if max_lbl == 0 {
            continue;
        }

        let mut stats: Vec<CompStats> = vec![
            CompStats {
                area: 0,
                min_x: u32::MAX,
                min_y: u32::MAX,
                max_x: 0,
                max_y: 0,
                sum_x: 0.0,
                sum_y: 0.0,
                sum_gray: 0.0,
            };
            max_lbl + 1
        ];

        for y in 0..h {
            let off = (y * w) as usize;
            for x in 0..w {
                let lbl = lbl_raw[off + x as usize] as usize;
                if lbl == 0 {
                    continue;
                }
                let s = &mut stats[lbl];
                s.area += 1;
                if x < s.min_x {
                    s.min_x = x;
                }
                if x > s.max_x {
                    s.max_x = x;
                }
                if y < s.min_y {
                    s.min_y = y;
                }
                if y > s.max_y {
                    s.max_y = y;
                }
                s.sum_x += x as f64;
                s.sum_y += y as f64;
                s.sum_gray += gray_raw[off + x as usize] as f64;
            }
        }

        for (lbl, s) in stats.iter().enumerate().skip(1) {
            let area = s.area as f32;
            if area < min_area || area > max_area {
                continue;
            }
            if let Some(exp_area) = qr_expected_fid_area {
                if area < exp_area * 0.25 || area > exp_area * 4.8 {
                    continue;
                }
            }

            let bw = (s.max_x - s.min_x + 1) as f32;
            let bh = (s.max_y - s.min_y + 1) as f32;
            if bw < 3.0 || bh < 3.0 {
                continue;
            }

            let cx = (s.sum_x / s.area as f64) as f32;
            let cy = (s.sum_y / s.area as f64) as f32;

            if let Some(q) = qr_quad {
                if point_in_expanded_quad([cx, cy], q, 0.14) {
                    continue;
                }
            }

            // MinAreaRect por varredura de 30 angulos em [0, 90) graus (evita degeneracao 45 graus da PCA em quadrados)
            let lbl_u32 = lbl as u32;
            let mut border_pts: Vec<[f32; 2]> = Vec::new();
            for y in s.min_y..=s.max_y {
                let off = (y * w) as usize;
                for x in s.min_x..=s.max_x {
                    if lbl_raw[off + x as usize] != lbl_u32 {
                        continue;
                    }
                    let is_edge = x == s.min_x
                        || x == s.max_x
                        || y == s.min_y
                        || y == s.max_y
                        || lbl_raw[off + x as usize - 1] != lbl_u32
                        || lbl_raw[off + x as usize + 1] != lbl_u32
                        || lbl_raw[((y - 1) * w) as usize + x as usize] != lbl_u32
                        || lbl_raw[((y + 1) * w) as usize + x as usize] != lbl_u32;
                    if is_edge {
                        border_pts.push([x as f32 - cx, y as f32 - cy]);
                    }
                }
            }
            if border_pts.is_empty() {
                continue;
            }

            let mut best_rect_area = f32::MAX;
            let mut rw = bw;
            let mut rh = bh;
            for step in 0..30 {
                let angle = (step as f32) * (std::f32::consts::FRAC_PI_2 / 30.0);
                let cos_t = angle.cos();
                let sin_t = angle.sin();
                let mut u_min = f32::MAX;
                let mut u_max = f32::MIN;
                let mut v_min = f32::MAX;
                let mut v_max = f32::MIN;
                for p in &border_pts {
                    let u = p[0] * cos_t + p[1] * sin_t;
                    let v = -p[0] * sin_t + p[1] * cos_t;
                    if u < u_min { u_min = u; }
                    if u > u_max { u_max = u; }
                    if v < v_min { v_min = v; }
                    if v > v_max { v_max = v; }
                }
                let tw = (u_max - u_min + 1.0).max(1.0);
                let th = (v_max - v_min + 1.0).max(1.0);
                let r_area = tw * th;
                if r_area < best_rect_area {
                    best_rect_area = r_area;
                    rw = tw;
                    rh = th;
                }
            }

            let aspect = rw.min(rh) / rw.max(rh);
            if aspect < 0.65 {
                continue;
            }
            let rectangularity = area / best_rect_area.max(1.0);
            // Circulos preenchidos tem ~0.785; quadrados solidos tem ~0.88-1.00
            if rectangularity < 0.72 {
                continue;
            }

            let mean_gray = (s.sum_gray / s.area as f64) as f32;
            // Verificar contraste contra o fundo local (funciona mesmo sob sombra forte)
            let pad = 4u32;
            let bx0 = s.min_x.saturating_sub(pad);
            let by0 = s.min_y.saturating_sub(pad);
            let bx1 = (s.max_x + pad).min(w - 1);
            let by1 = (s.max_y + pad).min(h - 1);
            let mut bg_sum = 0.0f32;
            let mut bg_cnt = 0u32;
            for y in by0..=by1 {
                let off = (y * w) as usize;
                for x in bx0..=bx1 {
                    if lbl_raw[off + x as usize] == 0 {
                        bg_sum += gray_raw[off + x as usize] as f32;
                        bg_cnt += 1;
                    }
                }
            }
            let local_bg = if bg_cnt > 0 { bg_sum / bg_cnt as f32 } else { 220.0 };
            if mean_gray > 155.0 || mean_gray > local_bg * 0.72 {
                continue;
            }

            // Deduplicar candidatos proximos
            let mut dup = false;
            for existing in &mut candidates {
                if (existing.cx - cx).abs() < 6.0 && (existing.cy - cy).abs() < 6.0 {
                    dup = true;
                    if rectangularity > existing.rectangularity {
                        *existing = SquareCandidate {
                            cx,
                            cy,
                            area,
                            rectangularity,
                            aspect,
                            mean_gray,
                        };
                    }
                    break;
                }
            }
            if !dup {
                candidates.push(SquareCandidate {
                    cx,
                    cy,
                    area,
                    rectangularity,
                    aspect,
                    mean_gray,
                });
            }
        }
    }

    candidates
}

fn order_quad_points(pts: [[f32; 2]; 4], qr_quad: Option<&[[f32; 2]; 4]>) -> [[f32; 2]; 4] {
    let center = [
        (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) * 0.25,
        (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) * 0.25,
    ];

    if let Some(q) = qr_quad {
        let u_vec = [q[1][0] - q[0][0], q[1][1] - q[0][1]];
        let v_vec = [q[3][0] - q[0][0], q[3][1] - q[0][1]];
        let un = norm(u_vec).max(1e-5);
        let vn = norm(v_vec).max(1e-5);
        let u_norm = [u_vec[0] / un, u_vec[1] / un];
        let v_norm = [v_vec[0] / vn, v_vec[1] / vn];

        let mut tl_i = 0;
        let mut br_i = 0;
        let mut tr_i = 0;
        let mut bl_i = 0;
        let mut min_sum = f32::MAX;
        let mut max_sum = f32::MIN;
        let mut max_diff = f32::MIN;
        let mut min_diff = f32::MAX;

        for (i, p) in pts.iter().enumerate() {
            let rx = p[0] - center[0];
            let ry = p[1] - center[1];
            let up = rx * u_norm[0] + ry * u_norm[1];
            let vp = rx * v_norm[0] + ry * v_norm[1];
            let s = up + vp;
            let d = up - vp;
            if s < min_sum { min_sum = s; tl_i = i; }
            if s > max_sum { max_sum = s; br_i = i; }
            if d > max_diff { max_diff = d; tr_i = i; }
            if d < min_diff { min_diff = d; bl_i = i; }
        }
        return [pts[tl_i], pts[tr_i], pts[br_i], pts[bl_i]];
    }

    let mut tl_i = 0;
    let mut br_i = 0;
    let mut tr_i = 0;
    let mut bl_i = 0;
    let mut min_sum = f32::MAX;
    let mut max_sum = f32::MIN;
    let mut min_diff = f32::MAX;
    let mut max_diff = f32::MIN;
    for (i, p) in pts.iter().enumerate() {
        let s = p[0] + p[1];
        let d = p[1] - p[0];
        if s < min_sum { min_sum = s; tl_i = i; }
        if s > max_sum { max_sum = s; br_i = i; }
        if d < min_diff { min_diff = d; tr_i = i; }
        if d > max_diff { max_diff = d; bl_i = i; }
    }
    [pts[tl_i], pts[tr_i], pts[br_i], pts[bl_i]]
}

fn cos_angle(a: [f32; 2], b: [f32; 2], c: [f32; 2]) -> f32 {
    let v1 = [a[0] - b[0], a[1] - b[1]];
    let v2 = [c[0] - b[0], c[1] - b[1]];
    let denom = norm(v1) * norm(v2);
    if denom < 1e-5 {
        return 1.0;
    }
    ((v1[0] * v2[0] + v1[1] * v2[1]) / denom).abs()
}

pub fn select_fiducial_quad(
    candidates: &[SquareCandidate],
    spec: &OmrLayoutSpec,
    qr_quad: Option<&[[f32; 2]; 4]>,
) -> Option<[[f32; 2]; 4]> {
    if candidates.len() < 4 {
        return None;
    }

    let mut filtered: Vec<SquareCandidate> = candidates.to_vec();
    let mut qr_meta: Option<([f32; 2], [f32; 2], [f32; 2], f32)> = None;

    if let Some(q) = qr_quad {
        let qr_center = [
            (q[0][0] + q[1][0] + q[2][0] + q[3][0]) * 0.25,
            (q[0][1] + q[1][1] + q[2][1] + q[3][1]) * 0.25,
        ];
        let u_raw = [q[1][0] - q[0][0], q[1][1] - q[0][1]];
        let v_raw = [q[3][0] - q[0][0], q[3][1] - q[0][1]];
        let qr_w = norm(u_raw);
        let qr_h = norm(v_raw);
        let qr_side = (qr_w + qr_h) * 0.5;
        let qr_u = [u_raw[0] / qr_w.max(1e-5), u_raw[1] / qr_w.max(1e-5)];
        let qr_v = [v_raw[0] / qr_h.max(1e-5), v_raw[1] / qr_h.max(1e-5)];

        let roi: Vec<SquareCandidate> = filtered
            .iter()
            .filter(|c| {
                let rx = c.cx - qr_center[0];
                let ry = c.cy - qr_center[1];
                let du = rx * qr_u[0] + ry * qr_u[1];
                let dv = rx * qr_v[0] + ry * qr_v[1];
                du >= 0.45 * qr_side
                    && du <= 7.8 * qr_side
                    && dv >= -1.8 * qr_side
                    && dv <= 8.0 * qr_side
            })
            .cloned()
            .collect();
        if roi.len() >= 4 {
            filtered = roi;
        }
        qr_meta = Some((qr_center, qr_u, qr_v, qr_side));
    }

    filtered.sort_by(|a, b| {
        let sa = a.rectangularity * 1.4 + a.aspect * 0.8 - a.mean_gray / 255.0;
        let sb = b.rectangularity * 1.4 + b.aspect * 0.8 - b.mean_gray / 255.0;
        sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
    });
    let pool = &filtered[..filtered.len().min(20)];

    let mut best_score = f32::INFINITY;
    let mut best_quad: Option<[[f32; 2]; 4]> = None;
    let n = pool.len();

    for i in 0..n {
        for j in (i + 1)..n {
            for k in (j + 1)..n {
                for l in (k + 1)..n {
                    let combo = [&pool[i], &pool[j], &pool[k], &pool[l]];
                    let max_a = combo.iter().map(|c| c.area).fold(0.0f32, f32::max);
                    let min_a = combo.iter().map(|c| c.area).fold(f32::MAX, f32::min);
                    if min_a <= 0.0 || (max_a / min_a) > 1.85 {
                        continue;
                    }

                    let raw_pts = [
                        [combo[0].cx, combo[0].cy],
                        [combo[1].cx, combo[1].cy],
                        [combo[2].cx, combo[2].cy],
                        [combo[3].cx, combo[3].cy],
                    ];
                    let quad = order_quad_points(raw_pts, qr_quad);
                    let [tl, tr, br, bl] = quad;

                    let top_w = dist2(tr, tl).sqrt();
                    let bot_w = dist2(br, bl).sqrt();
                    let left_h = dist2(bl, tl).sqrt();
                    let right_h = dist2(br, tr).sqrt();
                    if top_w.min(bot_w).min(left_h).min(right_h) < 25.0 {
                        continue;
                    }

                    let avg_w = 0.5 * (top_w + bot_w);
                    let avg_h = 0.5 * (left_h + right_h);
                    let w_diff = (top_w - bot_w).abs() / avg_w.max(1.0);
                    let h_diff = (left_h - right_h).abs() / avg_h.max(1.0);
                    if w_diff > 0.25 || h_diff > 0.25 {
                        continue;
                    }

                    let max_cos = cos_angle(bl, tl, tr)
                        .max(cos_angle(tl, tr, br))
                        .max(cos_angle(tr, br, bl))
                        .max(cos_angle(br, bl, tl));
                    if max_cos > 0.38 {
                        continue;
                    }

                    let measured_ratio = avg_w / avg_h.max(1.0);
                    let ratio_err = (measured_ratio - spec.aspect_ratio).abs() / spec.aspect_ratio.max(0.1);
                    if ratio_err > 0.28 {
                        continue;
                    }

                    let mean_rect = combo.iter().map(|c| c.rectangularity).sum::<f32>() * 0.25;
                    let mut penalty = ratio_err * 3.0 + w_diff + h_diff + max_cos - mean_rect * 0.9;

                    if let Some((qr_center, qr_u, qr_v, qr_side)) = qr_meta {
                        if qr_side > 0.0 {
                            let rtx = tl[0] - qr_center[0];
                            let rty = tl[1] - qr_center[1];
                            let du_tl = rtx * qr_u[0] + rty * qr_u[1];
                            let dv_tl = rtx * qr_v[0] + rty * qr_v[1];
                            let expected_du_tl = avg_w * (23.5 / spec.fid_span_w_mm);
                            let expected_dv_tl = -avg_w * (14.2 / spec.fid_span_w_mm);
                            let tl_err = ((du_tl - expected_du_tl).abs()
                                + (dv_tl - expected_dv_tl).abs())
                                / avg_w.max(1.0);
                            if tl_err > 0.45 {
                                continue;
                            }
                            penalty += tl_err * 1.5;
                        }
                    }

                    if penalty < best_score {
                        best_score = penalty;
                        best_quad = Some(quad);
                    }
                }
            }
        }
    }

    best_quad
}

/// Resolve sistema linear 8x8 para homografia dst(u,v) -> src(x,y) (para backward-warp).
pub fn solve_homography(src: [[f32; 2]; 4], dst: [[f32; 2]; 4]) -> Option<[f64; 9]> {
    let mut a = [[0.0f64; 9]; 8];
    for i in 0..4 {
        let sx = src[i][0] as f64;
        let sy = src[i][1] as f64;
        let dx = dst[i][0] as f64;
        let dy = dst[i][1] as f64;
        let r0 = 2 * i;
        let r1 = r0 + 1;
        a[r0] = [sx, sy, 1.0, 0.0, 0.0, 0.0, -dx * sx, -dx * sy, dx];
        a[r1] = [0.0, 0.0, 0.0, sx, sy, 1.0, -dy * sx, -dy * sy, dy];
    }

    for col in 0..8 {
        let mut pivot = col;
        let mut best = a[col][col].abs();
        for row in (col + 1)..8 {
            let val = a[row][col].abs();
            if val > best {
                best = val;
                pivot = row;
            }
        }
        if best < 1e-10 {
            return None;
        }
        if pivot != col {
            a.swap(col, pivot);
        }
        let div = a[col][col];
        for c in col..9 {
            a[col][c] /= div;
        }
        for row in 0..8 {
            if row == col {
                continue;
            }
            let factor = a[row][col];
            if factor != 0.0 {
                for c in col..9 {
                    a[row][c] -= factor * a[col][c];
                }
            }
        }
    }

    Some([
        a[0][8], a[1][8], a[2][8], a[3][8], a[4][8], a[5][8], a[6][8], a[7][8], 1.0,
    ])
}

/// Aplica homografia com interpolacao bilinear mapeando cada pixel de destino (dst) -> origem (src).
pub fn warp_perspective_rgb(
    src_img: &RgbImage,
    fid_quad: [[f32; 2]; 4],
    warp_w: u32,
    warp_h: u32,
) -> Option<RgbImage> {
    let dst_quad = [
        [0.0f32, 0.0],
        [warp_w as f32, 0.0],
        [warp_w as f32, warp_h as f32],
        [0.0, warp_h as f32],
    ];
    // Calculamos H_inv: dst -> src
    let h = solve_homography(dst_quad, fid_quad)?;

    let sw = src_img.width() as i32;
    let sh = src_img.height() as i32;
    let sraw = src_img.as_raw();
    let mut out = vec![255u8; (warp_w * warp_h * 3) as usize];

    for y in 0..warp_h {
        let yf = y as f64;
        let row_off = (y * warp_w * 3) as usize;
        for x in 0..warp_w {
            let xf = x as f64;
            let denom = h[6] * xf + h[7] * yf + h[8];
            if denom.abs() < 1e-9 {
                continue;
            }
            let sx = (h[0] * xf + h[1] * yf + h[2]) / denom;
            let sy = (h[3] * xf + h[4] * yf + h[5]) / denom;

            let x0 = sx.floor() as i32;
            let y0 = sy.floor() as i32;
            if x0 < 0 || y0 < 0 || x0 + 1 >= sw || y0 + 1 >= sh {
                if x0 >= 0 && y0 >= 0 && x0 < sw && y0 < sh {
                    let idx = ((y0 * sw + x0) * 3) as usize;
                    let oi = row_off + (x * 3) as usize;
                    out[oi] = sraw[idx];
                    out[oi + 1] = sraw[idx + 1];
                    out[oi + 2] = sraw[idx + 2];
                }
                continue;
            }
            let fx = sx - x0 as f64;
            let fy = sy - y0 as f64;
            let w00 = (1.0 - fx) * (1.0 - fy);
            let w10 = fx * (1.0 - fy);
            let w01 = (1.0 - fx) * fy;
            let w11 = fx * fy;

            let i00 = ((y0 * sw + x0) * 3) as usize;
            let i10 = i00 + 3;
            let i01 = i00 + (sw * 3) as usize;
            let i11 = i01 + 3;
            let oi = row_off + (x * 3) as usize;

            for c in 0..3 {
                let val = sraw[i00 + c] as f64 * w00
                    + sraw[i10 + c] as f64 * w10
                    + sraw[i01 + c] as f64 * w01
                    + sraw[i11 + c] as f64 * w11;
                out[oi + c] = val.round().clamp(0.0, 255.0) as u8;
            }
        }
    }

    RgbImage::from_raw(warp_w, warp_h, out)
}
