// Only use paths reconstructed from current scan IDs. Never open a file by
// invoking its registered application, evaluating markup or following links.
use crate::{matches_file, ordinary, stamp, valid, Item};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{
    codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage, ImageDecoder, ImageReader,
    Limits,
};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    io::{Cursor, Read},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

const MAX_BYTES: u64 = 32 * 1024 * 1024;
const MAX_PIXELS: u64 = 24_000_000;
const LIMIT: usize = 8000;
const CHANGED: &str = "Файл изменился или недоступен";
const OVERSIZE: &str = "Слишком большое изображение для предпросмотра";
const INVALID: &str = "Изображение не удалось прочитать";

#[derive(Serialize, Default)]
pub struct Preview {
    pub size: u64,
    pub modified: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub image: Option<String>,
    pub text: Option<String>,
    pub truncated: bool,
    pub message: Option<&'static str>,
}

fn raster(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "png" | "jpeg" | "jpg" | "bmp" | "gif" | "webp"
            )
        })
}

fn open(path: &Path, size: u64, modified: u64) -> Result<fs::File, &'static str> {
    if !valid(path) {
        return Err(CHANGED);
    }
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = opts.open(path).map_err(|_| CHANGED)?;
    let m = file.metadata().map_err(|_| CHANGED)?;
    if !ordinary(&m) || !m.is_file() || m.len() != size || stamp(&m) != Some(modified) {
        return Err(CHANGED);
    }
    Ok(file)
}

fn decode(path: &Path, size: u64, modified: u64) -> Result<DynamicImage, &'static str> {
    if size > MAX_BYTES {
        return Err(OVERSIZE);
    }
    let mut bytes = Vec::new();
    open(path, size, modified)?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| CHANGED)?;
    if bytes.len() as u64 != size {
        return Err(CHANGED);
    }
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| INVALID)?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| INVALID)?;
    let (w, h) = decoder.dimensions();
    if w == 0
        || h == 0
        || u64::from(w) * u64::from(h) > MAX_PIXELS
        || decoder.total_bytes() > 128 * 1024 * 1024
    {
        return Err(OVERSIZE);
    }
    let orientation = decoder.orientation().ok();
    let mut img = DynamicImage::from_decoder(decoder).map_err(|_| INVALID)?;
    if let Some(o) = orientation {
        img.apply_orientation(o)
    }
    Ok(img)
}
pub fn preview(path: &Path, size: u64, modified: u64, thumb: bool) -> Result<Preview, String> {
    if !valid(path)
        || !fs::symlink_metadata(path)
            .is_ok_and(|m| m.is_file() && m.len() == size && stamp(&m) == Some(modified))
    {
        return Err(CHANGED.into());
    }
    let mut info = Preview {
        size,
        modified,
        ..Default::default()
    };
    if raster(path) {
        match decode(path, size, modified) {
            Ok(img) => {
                info.width = Some(img.width());
                info.height = Some(img.height());
                let (w, h) = if thumb { (240, 170) } else { (1460, 940) };
                let mut jpeg = Vec::new();
                let scaled = if img.width() <= w && img.height() <= h {
                    img
                } else {
                    img.resize(w, h, FilterType::Triangle)
                };
                JpegEncoder::new_with_quality(&mut jpeg, if thumb { 82 } else { 90 })
                    .encode_image(&scaled.to_rgb8())
                    .map_err(|_| INVALID)?;
                info.image = Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg)));
            }
            Err(reason) => info.message = Some(reason),
        }
    } else if !thumb
        && path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|ext| {
                matches!(
                    ext.to_ascii_lowercase().as_str(),
                    "md" | "txt"
                        | "csv"
                        | "log"
                        | "json"
                        | "srt"
                        | "xml"
                        | "rs"
                        | "ts"
                        | "py"
                        | "css"
                        | "yaml"
                        | "toml"
                        | "yml"
                )
            })
    {
        let mut bytes = Vec::new();
        open(path, size, modified)?
            .take(32768)
            .read_to_end(&mut bytes)
            .map_err(|_| CHANGED)?;
        info.truncated = size > bytes.len() as u64;
        if !bytes.contains(&0) {
            info.text = Some(String::from_utf8_lossy(&bytes).into_owned())
        }
    }
    if info.text.is_none() && info.image.is_none() && info.message.is_none() {
        info.message = Some("Для этого формата доступны только свойства")
    }
    Ok(info)
}

#[derive(Serialize, Clone)]
pub struct Image {
    pub id: String,
    pub width: u32,
    pub height: u32,
}
#[derive(Serialize, Default)]
pub struct Comparison {
    pub groups: Vec<Vec<Image>>,
    pub checked: usize,
    pub skipped: usize,
    pub limited: bool,
}
struct Signature {
    ratio: f64,
    edges: u64,
    pixels: Vec<u8>,
}
impl Signature {
    fn new(img: &DynamicImage) -> Self {
        let small = img.thumbnail_exact(9, 8);
        let y = small.to_luma8();
        let mut edges = 0u64;
        for row in y.as_raw().chunks(9) {
            for pair in row.windows(2) {
                edges = (edges << 1) | u64::from(pair[0] > pair[1].saturating_add(3));
            }
        }
        let pixels = img.thumbnail_exact(12, 12).to_rgb8().into_raw();
        Self {
            ratio: img.width() as f64 / img.height() as f64,
            edges,
            pixels,
        }
    }
    fn close(&self, other: &Self) -> bool {
        if (self.ratio / other.ratio - 1.0).abs() > 0.05
            || (self.edges ^ other.edges).count_ones() > 9
        {
            return false;
        }
        let mut delta = 0u32;
        let threshold = self.pixels.len() as u32 * 15;
        for (a, b) in self.pixels.iter().zip(&other.pixels) {
            delta += a.abs_diff(*b) as u32;
            if delta > threshold {
                return false;
            }
        }
        true
    }
}
pub fn compare(
    items: &[Item],
    rules: &crate::protection::Rules,
    stop: &AtomicBool,
    mut event: impl FnMut(usize, &str),
) -> Result<Comparison, String> {
    let mut out = Comparison::default();
    let mut seen = HashSet::new();
    let mut exact = HashSet::new();
    let mut groups = Vec::<(Signature, Vec<Image>)>::new();
    for item in items
        .iter()
        .filter(|i| crate::personal(&i.kind) && raster(&i.path))
    {
        if stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        if out.checked >= LIMIT {
            out.limited = true;
            break;
        }
        if rules.covers(&item.path) || item.group.is_some_and(|g| exact.contains(&g)) {
            continue;
        }
        out.checked += 1;
        if out.checked == 1 || out.checked % 10 == 0 {
            event(out.checked, "photos")
        }
        if !matches_file(item, &item.path)
            || !fs::File::open(&item.path)
                .and_then(|f| crate::physical(&f))
                .is_ok_and(|key| seen.insert(key))
        {
            out.skipped += 1;
            continue;
        }
        let Ok(img) = decode(&item.path, item.size, item.modified) else {
            out.skipped += 1;
            continue;
        };
        if img.width() < 64 || img.height() < 64 {
            out.skipped += 1;
            continue;
        }
        if let Some(g) = item.group {
            exact.insert(g);
        }
        let attr = Image {
            id: item.id.clone(),
            width: img.width(),
            height: img.height(),
        };
        let signature = Signature::new(&img);
        if let Some((_, matches)) = groups.iter_mut().find(|(k, _)| k.close(&signature)) {
            matches.push(attr)
        } else {
            groups.push((signature, vec![attr]))
        }
    }
    for (_, mut images) in groups.into_iter().filter(|(_, group)| group.len() > 1) {
        images.sort_by_key(|i| std::cmp::Reverse(u64::from(i.width) * u64::from(i.height)));
        out.groups.push(images);
    }
    if stop.load(Ordering::Relaxed) {
        return Err("Проверка остановлена".into());
    }
    event(out.checked, "photos");
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;
    fn inventory(path: &Path) -> Vec<Item> {
        crate::scan(
            &[crate::Root("pictures".into(), path.into())],
            7,
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap()
        .files
    }
    #[test]
    fn small_preview_separates_resized_from_duplicates_and_unrelated() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let pattern = image::RgbImage::from_fn(256, 128, |x, y| {
            image::Rgb([x as u8, y as u8, (x / 2) as u8])
        });
        pattern.save(root.join("a.png")).unwrap();
        fs::copy(root.join("a.png"), root.join("copy.png")).unwrap();
        image::imageops::resize(&pattern, 128, 64, FilterType::Triangle)
            .save(root.join("scaled.png"))
            .unwrap();
        image::RgbImage::from_pixel(256, 128, image::Rgb([0, 10, 250]))
            .save(root.join("blue.png"))
            .unwrap();
        fs::write(root.join("bad.jpg"), "invalid").unwrap();
        let files = inventory(&root);
        let run = |stop| {
            compare(
                &files,
                &Default::default(),
                &AtomicBool::new(stop),
                |_, _| {},
            )
        };
        assert!(run(true).is_err());
        let res = run(false).unwrap();
        assert_eq!(
            (res.groups.len(), res.groups[0].len(), res.skipped),
            (1, 2, 1)
        );
        assert_eq!(res.groups[0][0].width, 256);
        let img = files
            .iter()
            .find(|i| i.path.ends_with("scaled.png"))
            .unwrap();
        let p = preview(&img.path, img.size, img.modified, true).unwrap();
        assert!(p.image.unwrap().starts_with("data:image/jpeg;base64,"));
    }
    #[test]
    fn bounded_plain_text_and_changed_input() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let file = root.join("sample.txt");
        fs::write(&file, "<b>text</b>".repeat(10000)).unwrap();
        let item = inventory(&root).pop().unwrap();
        let p = preview(&file, item.size, item.modified, false).unwrap();
        assert!(p.truncated && p.text.unwrap().starts_with("<b>"));
        fs::write(&file, "changed").unwrap();
        assert!(preview(&file, item.size, item.modified, false).is_err());
        assert_eq!(decode(&file, MAX_BYTES + 1, 0).unwrap_err(), OVERSIZE);
    }
}
