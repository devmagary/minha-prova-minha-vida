use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::{codecs::jpeg::JpegEncoder, DynamicImage, Rgb, RgbImage};
use imageproc::drawing::draw_hollow_circle_mut;

use crate::bubbles::BubbleVisualMark;

const MAX_ANNOTATED_BYTES: usize = 340 * 1024; // <= 350 KB garantindo margem de seguranca

fn draw_thick_circle(img: &mut RgbImage, cx: i32, cy: i32, radius: i32, color: Rgb<u8>) {
    for r in (radius.saturating_sub(1))..=(radius + 1) {
        if r > 0 {
            draw_hollow_circle_mut(img, (cx, cy), r, color);
        }
    }
}

pub fn render_annotated_jpeg_base64(
    warped_rgb: &RgbImage,
    visuals: &[BubbleVisualMark],
) -> Option<String> {
    let mut canvas = warped_rgb.clone();

    for v in visuals {
        let pt_x = v.cx.round() as i32;
        let pt_y = v.cy.round() as i32;
        let rad = (v.r_px * 1.05).round().max(8.0) as i32;
        if v.marked {
            let color = if v.correct {
                Rgb([0, 175, 0])
            } else {
                Rgb([225, 0, 0])
            };
            draw_thick_circle(&mut canvas, pt_x, pt_y, rad, color);
        }
        if v.highlight_expected {
            draw_thick_circle(&mut canvas, pt_x, pt_y, rad + 4, Rgb([0, 110, 220]));
        }
    }

    for quality in [84u8, 72u8, 58u8] {
        let mut buf: Vec<u8> = Vec::with_capacity(64 * 1024);
        let mut enc = JpegEncoder::new_with_quality(&mut buf, quality);
        if enc
            .encode(
                canvas.as_raw(),
                canvas.width(),
                canvas.height(),
                image::ExtendedColorType::Rgb8,
            )
            .is_ok()
            && buf.len() <= MAX_ANNOTATED_BYTES
        {
            return Some(STANDARD.encode(&buf));
        }
    }

    // Fallback com reducao proporcional caso imagem exceda 340 KB
    let scaled = DynamicImage::ImageRgb8(canvas).resize(
        (warped_rgb.width() * 3) / 4,
        (warped_rgb.height() * 3) / 4,
        image::imageops::FilterType::Triangle,
    );
    let rgb = scaled.to_rgb8();
    let mut buf: Vec<u8> = Vec::with_capacity(48 * 1024);
    let mut enc = JpegEncoder::new_with_quality(&mut buf, 75);
    enc.encode(
        rgb.as_raw(),
        rgb.width(),
        rgb.height(),
        image::ExtendedColorType::Rgb8,
    )
    .ok()?;
    Some(STANDARD.encode(&buf))
}
