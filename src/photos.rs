use crate::Result;
use image::{DynamicImage, ImageFormat, ImageReader, imageops::FilterType};
use std::{
    collections::{BTreeMap, HashMap},
    io::Cursor,
    path::Path,
};
pub fn supported(p: &Path) -> bool {
    matches!(
        p.extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase()
            .as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "bmp"
    )
}
fn decode(p: &Path) -> Result<DynamicImage> {
    let mut r = ImageReader::open(p)?.with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(128 * 1024 * 1024);
    limits.max_image_width = Some(12000);
    limits.max_image_height = Some(12000);
    r.limits(limits);
    let mut decoder = r.into_decoder()?;
    use image::ImageDecoder;
    let orientation = decoder.orientation()?;
    if decoder.total_bytes() > 112 * 1024 * 1024 {
        return Err("Image too large".into());
    }
    let mut image = DynamicImage::from_decoder(decoder)?;
    image.apply_orientation(orientation);
    Ok(image)
}
pub fn thumbnail(p: &Path) -> Result<Vec<u8>> {
    let mut out = Cursor::new(Vec::new());
    decode(p)?
        .thumbnail(360, 240)
        .to_rgb8()
        .write_to(&mut out, ImageFormat::Jpeg)?;
    Ok(out.into_inner())
}
#[derive(Clone, Copy)]
pub struct Fingerprint {
    bits: u64,
    color: [u8; 3],
    aspect: f32,
}
pub fn fingerprint(p: &Path) -> Result<Fingerprint> {
    let im = decode(p)?;
    let small = im.resize_exact(9, 8, FilterType::Triangle);
    let luma = small.to_luma8();
    let mut bits = 0;
    for row in luma.rows() {
        let pixels: Vec<_> = row.map(|v| v[0]).collect();
        for pair in pixels.windows(2) {
            bits = (bits << 1) | u64::from(pair[0] > pair[1]);
        }
    }
    let color = small
        .resize_exact(1, 1, FilterType::Triangle)
        .to_rgb8()
        .get_pixel(0, 0)
        .0;
    Ok(Fingerprint {
        bits,
        color,
        aspect: im.width() as f32 / im.height() as f32,
    })
}
impl Fingerprint {
    fn matches(self, b: Self) -> bool {
        (self.bits ^ b.bits).count_ones() <= 5
            && (self.aspect / b.aspect - 1.0).abs() < 0.12
            && self
                .color
                .iter()
                .zip(b.color)
                .all(|(x, y)| x.abs_diff(y) <= 30)
    }
}
// At most five differing bits leave at least one of six disjoint bands intact.
// Compare only against representatives, so weak matches cannot chain across a group.
pub fn clusters(items: Vec<(usize, Fingerprint)>) -> Vec<Vec<usize>> {
    let mut bands: HashMap<(usize, u64), Vec<usize>> = HashMap::new();
    let mut leaders = BTreeMap::new();
    let mut groups: Vec<Vec<usize>> = vec![];
    for (id, fp) in items {
        let keys = std::array::from_fn::<_, 6, _>(|i| (i, (fp.bits >> (i * 11)) & 2047));
        let group = keys
            .iter()
            .filter_map(|k| bands.get(k))
            .flatten()
            .find(|&&g| fp.matches(leaders[&g]))
            .copied();
        if let Some(g) = group {
            groups[g].push(id)
        } else {
            let g = groups.len();
            for key in keys {
                bands.entry(key).or_default().push(g)
            }
            leaders.insert(g, fp);
            groups.push(vec![id]);
        }
    }
    groups.retain(|g| g.len() > 1);
    groups.sort_by_key(|g| std::cmp::Reverse(g.len()));
    groups
}
