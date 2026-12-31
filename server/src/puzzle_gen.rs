use std::io::Cursor;

use bytes::Bytes;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageBuffer, Rgb};
use rand::seq::SliceRandom;
use rand::Rng;

use crate::models::{PieceEdges, PieceState, PieceZone, PresetInfo};

const PRESET_PICNIC_PARK: &[u8] = include_bytes!("../assets/presets/picnic-park.jpg");
const PRESET_CAMPING_ADVENTURE: &[u8] =
    include_bytes!("../assets/presets/camping-adventure.jpg");
const PRESET_SEASIDE_BICYCLE: &[u8] =
    include_bytes!("../assets/presets/seaside-bicycle.jpg");

#[derive(Clone, Debug)]
pub struct ProcessedImage {
    pub bytes: Bytes,
    pub content_type: &'static str,
    pub width: u32,
    pub height: u32,
    pub board_width: f64,
    pub board_height: f64,
}

pub fn list_presets() -> Vec<PresetInfo> {
    vec![
        PresetInfo {
            id: "picnic-park".to_string(),
            title: "Piknik Ceria & Corgi".to_string(),
            subtitle: "Animasi taman sakura, 2 teman piknik, Corgi, kucing & bebek".to_string(),
            preview_url: "/api/presets/picnic-park/image".to_string(),
        },
        PresetInfo {
            id: "camping-adventure".to_string(),
            title: "Kemah Hutan & Rubah".to_string(),
            subtitle: "Api unggun, campervan biru, burung hantu, rubah & kelinci".to_string(),
            preview_url: "/api/presets/camping-adventure/image".to_string(),
        },
        PresetInfo {
            id: "seaside-bicycle".to_string(),
            title: "Sepeda Pantai & Kucing".to_string(),
            subtitle: "Sepeda tandem, kucing di keranjang, mercusuar & anak anjing".to_string(),
            preview_url: "/api/presets/seaside-bicycle/image".to_string(),
        },
    ]
}

pub fn process_uploaded_image(
    raw: &[u8],
    max_dim: u32,
    world_max_dim: f64,
) -> Result<ProcessedImage, String> {
    if raw.is_empty() {
        return Err("File gambar kosong.".to_string());
    }

    let img = image::load_from_memory(raw)
        .map_err(|e| format!("Format gambar tidak didukung atau rusak: {e}"))?;

    let (w, h) = img.dimensions();
    if w < 100 || h < 100 {
        return Err("Resolusi gambar terlalu kecil (minimal 100x100 px).".to_string());
    }

    let resized: DynamicImage = if w > max_dim || h > max_dim {
        img.resize(max_dim, max_dim, FilterType::Triangle)
    } else {
        img
    };

    encode_rgb_image(&resized.to_rgb8(), world_max_dim)
}

pub fn generate_preset_image(
    preset_id: &str,
    world_max_dim: f64,
) -> Result<ProcessedImage, String> {
    let embedded: Option<&'static [u8]> = match preset_id {
        "picnic-park" => Some(PRESET_PICNIC_PARK),
        "camping-adventure" => Some(PRESET_CAMPING_ADVENTURE),
        "seaside-bicycle" => Some(PRESET_SEASIDE_BICYCLE),
        _ => None,
    };

    if let Some(raw) = embedded {
        let reader = image::ImageReader::new(Cursor::new(raw))
            .with_guessed_format()
            .map_err(|e| format!("Gagal membaca preset '{preset_id}': {e}"))?;
        let (w, h) = reader
            .into_dimensions()
            .map_err(|e| format!("Gagal membaca dimensi preset '{preset_id}': {e}"))?;
        let (board_width, board_height) = compute_board_dimensions(w, h, world_max_dim);
        return Ok(ProcessedImage {
            bytes: Bytes::from_static(raw),
            content_type: "image/jpeg",
            width: w,
            height: h,
            board_width,
            board_height,
        });
    }

    let w = 1200u32;
    let h = 900u32;
    let buf = match preset_id {
        "sunset-archipelago" => render_sunset_archipelago(w, h),
        "neon-botanical" => render_neon_botanical(w, h),
        "retro-cosmos" => render_retro_cosmos(w, h),
        _ => return Err(format!("Preset '{preset_id}' tidak ditemukan.")),
    };
    encode_rgb_image(&buf, world_max_dim)
}

fn encode_rgb_image(
    rgb: &ImageBuffer<Rgb<u8>, Vec<u8>>,
    world_max_dim: f64,
) -> Result<ProcessedImage, String> {
    let (w, h) = rgb.dimensions();
    let mut out = Vec::with_capacity((w * h / 4) as usize);
    {
        let mut cursor = Cursor::new(&mut out);
        let mut enc = JpegEncoder::new_with_quality(&mut cursor, 88);
        enc.encode_image(rgb)
            .map_err(|e| format!("Gagal mengkompresi gambar: {e}"))?;
    }

    let (board_width, board_height) = compute_board_dimensions(w, h, world_max_dim);

    Ok(ProcessedImage {
        bytes: Bytes::from(out),
        content_type: "image/jpeg",
        width: w,
        height: h,
        board_width,
        board_height,
    })
}

pub fn compute_board_dimensions(width: u32, height: u32, world_max_dim: f64) -> (f64, f64) {
    let wf = width as f64;
    let hf = height as f64;
    if wf >= hf {
        (world_max_dim, (world_max_dim * (hf / wf)).round())
    } else {
        ((world_max_dim * (wf / hf)).round(), world_max_dim)
    }
}

/// Generates classic interlocking jigsaw pieces with matching complementary tab/blank edges.
pub fn generate_jigsaw_pieces(rows: u32, cols: u32, allow_rotation: bool) -> Vec<PieceState> {
    let mut rng = rand::rng();

    // Horizontal shared edges: (rows - 1) x cols
    // Value is edge of upper cell's bottom (+1 tab or -1 blank); lower cell's top is negated.
    let mut h_edges = vec![vec![0i8; cols as usize]; rows.saturating_sub(1) as usize];
    for r in 0..rows.saturating_sub(1) as usize {
        for c in 0..cols as usize {
            h_edges[r][c] = if rng.random_bool(0.5) { 1 } else { -1 };
        }
    }

    // Vertical shared edges: rows x (cols - 1)
    // Value is edge of left cell's right (+1 tab or -1 blank); right cell's left is negated.
    let mut v_edges = vec![vec![0i8; cols.saturating_sub(1) as usize]; rows as usize];
    for r in 0..rows as usize {
        for c in 0..cols.saturating_sub(1) as usize {
            v_edges[r][c] = if rng.random_bool(0.5) { 1 } else { -1 };
        }
    }

    let total = (rows * cols) as usize;
    let mut tray_orders: Vec<u32> = (0..total as u32).collect();
    tray_orders.shuffle(&mut rng);

    let mut pieces = Vec::with_capacity(total);
    let mut idx = 0usize;

    for r in 0..rows {
        for c in 0..cols {
            let top = if r == 0 {
                0
            } else {
                -h_edges[(r - 1) as usize][c as usize]
            };
            let bottom = if r + 1 == rows {
                0
            } else {
                h_edges[r as usize][c as usize]
            };
            let left = if c == 0 {
                0
            } else {
                -v_edges[r as usize][(c - 1) as usize]
            };
            let right = if c + 1 == cols {
                0
            } else {
                v_edges[r as usize][c as usize]
            };

            let is_edge = top == 0 || bottom == 0 || left == 0 || right == 0;
            let rotation = if allow_rotation {
                [0u16, 90, 180, 270][rng.random_range(0..4)]
            } else {
                0
            };

            pieces.push(PieceState {
                id: idx as u32,
                row: r,
                col: c,
                edges: PieceEdges {
                    top,
                    right,
                    bottom,
                    left,
                },
                is_edge,
                zone: PieceZone::Tray,
                tray_order: tray_orders[idx],
                x: 0.0,
                y: 0.0,
                rotation,
                locked_by: None,
                lock_expires_at: None,
                snapped_by: None,
                snapped_at: None,
            });
            idx += 1;
        }
    }

    pieces
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t.clamp(0.0, 1.0)
}

fn lerp_rgb(c1: [u8; 3], c2: [u8; 3], t: f32) -> [u8; 3] {
    [
        lerp(c1[0] as f32, c2[0] as f32, t) as u8,
        lerp(c1[1] as f32, c2[1] as f32, t) as u8,
        lerp(c1[2] as f32, c2[2] as f32, t) as u8,
    ]
}

fn render_sunset_archipelago(w: u32, h: u32) -> ImageBuffer<Rgb<u8>, Vec<u8>> {
    let mut img = ImageBuffer::new(w, h);
    let wf = w as f32;
    let hf = h as f32;
    let horizon = 0.62f32;
    let sun_x = 0.66f32;
    let sun_y = 0.40f32;

    for y in 0..h {
        let ny = y as f32 / hf;
        for x in 0..w {
            let nx = x as f32 / wf;
            let mut col = if ny < horizon {
                let t = ny / horizon;
                if t < 0.45 {
                    lerp_rgb([25, 22, 68], [134, 42, 98], t / 0.45)
                } else {
                    lerp_rgb([134, 42, 98], [249, 146, 68], (t - 0.45) / 0.55)
                }
            } else {
                let t = (ny - horizon) / (1.0 - horizon);
                let wave = ((nx * 28.0 + ny * 60.0).sin() * 0.5 + 0.5) * 0.14;
                let base = lerp_rgb([54, 48, 96], [14, 34, 62], t);
                let sun_glint = (1.0 - ((nx - sun_x).abs() / (0.14 + t * 0.18)).min(1.0)).powf(2.4);
                let shimmer = (sun_glint * (0.65 + wave * 2.5)).min(1.0);
                lerp_rgb(base, [255, 206, 118], shimmer * 0.78)
            };

            // Sun disc & glow
            let dx = (nx - sun_x) * (wf / hf);
            let dy = ny - sun_y;
            let dist = (dx * dx + dy * dy).sqrt();
            if ny < horizon {
                if dist < 0.12 {
                    col = lerp_rgb([255, 244, 198], [255, 196, 86], dist / 0.12);
                } else if dist < 0.34 {
                    let glow = (1.0 - (dist - 0.12) / 0.22).powf(2.2) * 0.45;
                    col = lerp_rgb(col, [255, 186, 102], glow);
                }
            }

            // Distant volcanic ridge
            let m1 = horizon
                - 0.04
                - 0.15 * (-(nx - 0.24).powi(2) / 0.025).exp()
                - 0.11 * (-(nx - 0.48).powi(2) / 0.032).exp()
                - 0.09 * (-(nx - 0.85).powi(2) / 0.02).exp();
            if ny >= m1 && ny < horizon {
                let shade = ((ny - m1) * 5.0).clamp(0.0, 1.0);
                col = lerp_rgb([74, 42, 84], [44, 28, 62], shade);
            }

            // Foreground island left
            let m2 = horizon + 0.04
                - 0.14 * (-(nx - 0.14).powi(2) / 0.018).exp()
                - 0.06 * (-(nx - 0.30).powi(2) / 0.012).exp();
            if ny >= m2 && ny < horizon + 0.07 {
                col = lerp_rgb([22, 54, 58], [13, 30, 38], ((ny - m2) * 6.0).clamp(0.0, 1.0));
            }

            // Sailboat right-center
            let bx = nx - 0.44;
            let by = ny - (horizon + 0.12);
            if bx.abs() < 0.055 && by > 0.0 && by < 0.024 && bx.abs() < 0.055 - by * 0.8 {
                col = [28, 22, 34];
            }
            // Main sail triangle
            if bx >= -0.004 && bx < 0.048 && by <= 0.0 && by > -0.13 {
                let max_x = 0.048 * (1.0 - (-by / 0.13));
                if bx <= max_x {
                    col = lerp_rgb([255, 245, 225], [244, 174, 120], (-by / 0.13) * 0.45);
                }
            }
            // Small red jib sail
            if bx <= -0.007 && bx > -0.044 && by <= -0.005 && by > -0.095 {
                let min_x = -0.044 * (1.0 - ((-by - 0.005) / 0.09));
                if bx >= min_x {
                    col = [225, 86, 74];
                }
            }

            // Decorative clouds
            for &(cx, cy, rx, ry) in &[
                (0.22f32, 0.22f32, 0.11f32, 0.022f32),
                (0.78f32, 0.18f32, 0.13f32, 0.025f32),
                (0.42f32, 0.30f32, 0.09f32, 0.018f32),
            ] {
                let cd = ((nx - cx) / rx).powi(2) + ((ny - cy) / ry).powi(2);
                if cd < 1.0 {
                    let a = (1.0 - cd).powf(1.3) * 0.42;
                    col = lerp_rgb(col, [255, 210, 176], a);
                }
            }

            img.put_pixel(x, y, Rgb(col));
        }
    }
    img
}

fn render_neon_botanical(w: u32, h: u32) -> ImageBuffer<Rgb<u8>, Vec<u8>> {
    let mut img = ImageBuffer::new(w, h);
    let wf = w as f32;
    let hf = h as f32;

    let palette: [[u8; 3]; 8] = [
        [244, 107, 69],  // coral
        [252, 196, 61],  // marigold
        [45, 198, 152],  // mint
        [37, 137, 224],  // azure
        [152, 82, 232],  // violet
        [236, 72, 153],  // magenta
        [18, 56, 74],    // deep teal
        [248, 241, 226], // cream
    ];

    let cols = 6;
    let rows = 4;

    for y in 0..h {
        let ny = y as f32 / hf;
        let gy = (ny * rows as f32).floor().min((rows - 1) as f32) as usize;
        let ly = (ny * rows as f32) - gy as f32;

        for x in 0..w {
            let nx = x as f32 / wf;
            let gx = (nx * cols as f32).floor().min((cols - 1) as f32) as usize;
            let lx = (nx * cols as f32) - gx as f32;

            let idx = (gx * 3 + gy * 5) % palette.len();
            let fg_idx = (idx + 3) % palette.len();
            let accent_idx = (idx + 5) % palette.len();

            let mut col = palette[idx];
            let pattern = (gx + gy * 2) % 4;

            match pattern {
                0 => {
                    // Quarter arch + dot
                    let d = (lx * lx + ly * ly).sqrt();
                    if d < 0.86 {
                        col = palette[fg_idx];
                    }
                    if d < 0.44 {
                        col = palette[accent_idx];
                    }
                }
                1 => {
                    // Diagonal leaf / vesica
                    let d1 = ((lx - 0.0).powi(2) + (ly - 1.0).powi(2)).sqrt();
                    let d2 = ((lx - 1.0).powi(2) + (ly - 0.0).powi(2)).sqrt();
                    if d1 < 0.95 && d2 < 0.95 {
                        col = palette[fg_idx];
                    }
                    if (lx - ly).abs() < 0.03 {
                        col = palette[7];
                    }
                }
                2 => {
                    // Concentric bullseye + stripes
                    let d = ((lx - 0.5).powi(2) + (ly - 0.5).powi(2)).sqrt();
                    if d < 0.42 {
                        col = palette[fg_idx];
                    }
                    if d < 0.22 {
                        col = palette[accent_idx];
                    }
                }
                _ => {
                    // Split wave + sun
                    let wave = 0.5 + 0.16 * (lx * std::f32::consts::TAU).sin();
                    if ly > wave {
                        col = palette[fg_idx];
                    }
                    let d = ((lx - 0.72).powi(2) + (ly - 0.26).powi(2)).sqrt();
                    if d < 0.15 {
                        col = palette[accent_idx];
                    }
                }
            }

            // Crisp tile seam accent for visual richness
            if lx < 0.02 || ly < 0.02 {
                col = lerp_rgb(col, [16, 22, 32], 0.35);
            }

            img.put_pixel(x, y, Rgb(col));
        }
    }
    img
}

fn render_retro_cosmos(w: u32, h: u32) -> ImageBuffer<Rgb<u8>, Vec<u8>> {
    let mut img = ImageBuffer::new(w, h);
    let wf = w as f32;
    let hf = h as f32;
    let aspect = wf / hf;

    for y in 0..h {
        let ny = y as f32 / hf;
        for x in 0..w {
            let nx = x as f32 / wf;

            // Deep space nebula background
            let n1 = ((nx * 4.5 + ny * 3.0).sin() * (nx * 2.1 - ny * 5.2).cos()) * 0.5 + 0.5;
            let mut col = lerp_rgb([10, 12, 32], [38, 20, 74], ny * 0.7 + n1 * 0.3);
            let nebula = (-(nx - 0.28).powi(2) / 0.08 - (ny - 0.34).powi(2) / 0.06).exp();
            col = lerp_rgb(col, [196, 52, 148], nebula * 0.55);
            let nebula2 = (-(nx - 0.76).powi(2) / 0.09 - (ny - 0.68).powi(2) / 0.07).exp();
            col = lerp_rgb(col, [26, 174, 198], nebula2 * 0.52);

            // Deterministic starfield
            let hash = ((x.wrapping_mul(374761393) ^ y.wrapping_mul(668265263))
                .wrapping_mul(1274126177))
                % 1000;
            if hash < 3 {
                col = [255, 250, 232];
            } else if hash < 7 {
                col = [168, 218, 255];
            }

            // Large ringed planet (center-right)
            let px = (nx - 0.58) * aspect;
            let py = ny - 0.48;
            let pdist = (px * px + py * py).sqrt();

            // Tilted ring equation
            let angle = -0.34f32;
            let rx = px * angle.cos() - py * angle.sin();
            let ry = px * angle.sin() + py * angle.cos();
            let ring_r = ((rx / 0.44).powi(2) + (ry / 0.11).powi(2)).sqrt();
            let in_ring = ring_r > 0.68 && ring_r < 1.02;

            // Back half of ring
            if in_ring && ry < 0.0 {
                let stripe = ((ring_r * 35.0).sin() * 0.5 + 0.5) * 0.4 + 0.6;
                col = lerp_rgb(col, [252, 208, 128], 0.85 * stripe);
            }

            // Planet body
            if pdist < 0.22 {
                let band = (py * 24.0 + (px * 4.0).sin() * 0.6).sin() * 0.5 + 0.5;
                let mut pcol = lerp_rgb([238, 114, 72], [250, 196, 98], band);
                let light = ((px + 0.12) * -2.2 + (py + 0.12) * -1.8 + 0.72).clamp(0.18, 1.0);
                pcol = [
                    (pcol[0] as f32 * light) as u8,
                    (pcol[1] as f32 * light) as u8,
                    (pcol[2] as f32 * light) as u8,
                ];
                col = pcol;
            }

            // Front half of ring
            if in_ring && ry >= 0.0 {
                let stripe = ((ring_r * 35.0).sin() * 0.5 + 0.5) * 0.4 + 0.6;
                col = lerp_rgb(col, [255, 224, 148], 0.92 * stripe);
            }

            // Teal moon (top-left)
            let mx = (nx - 0.22) * aspect;
            let my = ny - 0.26;
            let mdist = (mx * mx + my * my).sqrt();
            if mdist < 0.095 {
                let shade = (1.0 - (mx * 3.0 + my * 2.5 + 0.45).clamp(0.0, 0.85)).max(0.25);
                col = [
                    (82.0 * shade) as u8,
                    (226.0 * shade) as u8,
                    (214.0 * shade) as u8,
                ];
                // Crater
                let cd = ((mx + 0.025).powi(2) + (my - 0.02).powi(2)).sqrt();
                if cd < 0.024 {
                    col = lerp_rgb(col, [24, 96, 108], 0.5);
                }
            }

            // Retro crescent planet (bottom-left)
            let bx = (nx - 0.24) * aspect;
            let by = ny - 0.74;
            let bdist = (bx * bx + by * by).sqrt();
            if bdist < 0.075 {
                let bshade = ((bx + 0.04) * -6.0 + 0.7).clamp(0.2, 1.0);
                col = [
                    (226.0 * bshade) as u8,
                    (96.0 * bshade) as u8,
                    (178.0 * bshade) as u8,
                ];
            }

            img.put_pixel(x, y, Rgb(col));
        }
    }
    img
}
