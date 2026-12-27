use std::path::Path;
#[cfg(not(windows))]
pub(super) fn read(_: &Path) -> Option<String> {
    None
}

#[cfg(windows)]
pub(super) fn read(p: &Path) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use image::{codecs::png::PngEncoder, ExtendedColorType, ImageEncoder};
    use std::{os::windows::ffi::OsStrExt, ptr::null_mut};
    use windows_sys::Win32::{
        Graphics::Gdi::{
            CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GdiFlush, SelectObject,
            BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        },
        UI::{
            Shell::SHDefExtractIconW,
            WindowsAndMessaging::{DestroyIcon, DrawIconEx, DI_NORMAL},
        },
    };
    const SIDE: i32 = 96;
    const LEN: usize = SIDE as usize * SIDE as usize * 4;
    let name = p
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect::<Vec<_>>();
    // Only use a local binary in the verified installation directory. The shell
    // API selects its icon resource without starting the target application.
    let rgba = unsafe {
        let mut icon = null_mut();
        if SHDefExtractIconW(name.as_ptr(), 0, 0, &mut icon, null_mut(), SIDE as u32) != 0
            || icon.is_null()
        {
            return None;
        }
        let dc = CreateCompatibleDC(null_mut());
        if dc.is_null() {
            DestroyIcon(icon);
            return None;
        }
        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: SIDE,
                biHeight: -SIDE,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits = null_mut();
        let image = CreateDIBSection(dc, &bmi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        let mut pixels = Vec::new();
        if !image.is_null() && !bits.is_null() {
            let prev = SelectObject(dc, image);
            if !prev.is_null() {
                bits.cast::<u8>().write_bytes(0, LEN);
                if DrawIconEx(dc, 0, 0, icon, SIDE, SIDE, 0, null_mut(), DI_NORMAL) != 0
                    && GdiFlush() != 0
                {
                    pixels = std::slice::from_raw_parts(bits.cast::<u8>(), LEN).to_vec();
                }
                SelectObject(dc, prev);
            }
        }
        if !image.is_null() {
            DeleteObject(image);
        }
        DeleteDC(dc);
        DestroyIcon(icon);
        pixels
    };
    let mut rgba = rgba;
    if rgba.len() != LEN || !rgba.chunks_exact(4).any(|p| p[3] > 0) {
        return None;
    }
    for px in rgba.chunks_exact_mut(4) {
        px.swap(0, 2);
        let a = px[3] as u32;
        if a > 0 && a < 255 {
            for c in &mut px[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    let mut png = Vec::new();
    PngEncoder::new(&mut png)
        .write_image(&rgba, SIDE as u32, SIDE as u32, ExtendedColorType::Rgba8)
        .ok()?;
    Some(format!("data:image/png;base64,{}", STANDARD.encode(png)))
}
