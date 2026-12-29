//! Preserve the minimum CSS canvas even on displays whose usable area is
//! smaller than the configured window after Windows display scaling.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Frame {
    pub zoom: f64,
    pub minimum: (u32, u32),
    pub preferred: (u32, u32),
}

pub fn fit(
    minimum: (f64, f64),
    preferred: (f64, f64),
    work: (u32, u32),
    dpi: f64,
) -> Option<Frame> {
    if work.0 == 0
        || work.1 == 0
        || !dpi.is_finite()
        || dpi <= 0.0
        || minimum.0 <= 0.0
        || minimum.1 <= 0.0
    {
        return None;
    }
    let ratio = (f64::from(work.0) / (minimum.0 * dpi)).min(f64::from(work.1) / (minimum.1 * dpi));
    // Round down zoom, up physical bounds. At a fractional DPI setting the
    // last physical pixel must never toggle the compact-height breakpoint.
    let zoom = (ratio.min(1.0) * 1000.0).floor() / 1000.0;
    if zoom < 0.25 {
        return None;
    }
    let pixels = |logical: f64, bound: u32| ((logical * dpi * zoom).ceil() as u32).min(bound);
    let minimum = (pixels(minimum.0, work.0), pixels(minimum.1, work.1));
    Some(Frame {
        zoom,
        minimum,
        preferred: (
            pixels(preferred.0, work.0).max(minimum.0),
            pixels(preferred.1, work.1).max(minimum.1),
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scale_only_if_the_minimum_would_exceed_the_work_area() {
        let minimum = (960.0, 880.0);
        let defaults = (1200.0, 900.0);
        for dpi in [1.0, 1.25, 1.5, 1.75, 2.0] {
            for area in [
                (1920, 1032),
                (1366, 720),
                (1280, 883),
                (3840, 2112),
                (960, 880),
                (935, 1458),
            ] {
                let frame = fit(minimum, defaults, area, dpi).unwrap();
                assert_eq!(
                    frame.zoom == 1.0,
                    minimum.0 * dpi <= area.0 as f64 && minimum.1 * dpi <= area.1 as f64
                );
                for (n, low, target, high) in [
                    (minimum.0, frame.minimum.0, frame.preferred.0, area.0),
                    (minimum.1, frame.minimum.1, frame.preferred.1, area.1),
                ] {
                    assert!(f64::from(low) / (dpi * frame.zoom) >= n - 0.001);
                    assert!(low <= target && target <= high);
                }
            }
        }
        assert!(fit(minimum, defaults, (0, 0), 1.0).is_none());
        assert_eq!(
            fit(minimum, defaults, (1920, 1080), 1.0).unwrap().preferred,
            (1200, 900)
        );
    }
}
