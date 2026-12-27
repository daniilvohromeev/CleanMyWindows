use serde::Serialize;

#[derive(Default, Debug, Clone, Copy)]
pub struct Times {
    pub idle: u64,
    pub kernel: u64,
    pub user: u64,
}
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Utilization {
    pub idle: f64,
    pub user: f64,
    pub kernel: f64,
}
#[derive(Default, Clone, Debug, Serialize)]
pub struct Memory {
    pub committed: u64,
    pub limit: u64,
    pub peak: u64,
    pub system_cache: u64,
    pub paged_pool: u64,
    pub nonpaged_pool: u64,
    pub pagefiles: Option<Pages>,
}
#[derive(Default, Clone, Debug, Serialize)]
pub struct Pages {
    pub count: usize,
    pub total: u64,
    pub used: u64,
}
impl Times {
    pub fn delta(self, before: Times) -> Option<Utilization> {
        let idle = self.idle.checked_sub(before.idle)?;
        let user = self.user.checked_sub(before.user)?;
        // GetSystemTimes includes the idle thread in kernel time.
        let kernel = self.kernel.checked_sub(before.kernel)?.checked_sub(idle)?;
        let total = idle.checked_add(user)?.checked_add(kernel)?;
        if total == 0 {
            return None;
        }
        let units = |v: u64| (1000_u128 * v as u128 / total as u128) as u16;
        let mut shares = [units(user), units(kernel), units(idle)];
        let excess = 1000 - shares.iter().sum::<u16>();
        let mut rest = [user, kernel, idle].map(|v| 1000_u128 * v as u128 % total as u128);
        for _ in 0..excess {
            let i = rest.iter().enumerate().max_by_key(|(_, n)| *n)?.0;
            shares[i] += 1;
            rest[i] = 0
        }
        Some(Utilization {
            user: shares[0] as f64 / 10.0,
            kernel: shares[1] as f64 / 10.0,
            idle: shares[2] as f64 / 10.0,
        })
    }
}
pub fn pressure(
    total: u64,
    available: u64,
    details: Option<&Memory>,
    threshold: u32,
) -> Option<&'static str> {
    if available > total || total == 0 {
        return None;
    }
    let used = total.saturating_sub(available) as f64 * 100.0 / total as f64;
    let commit = details
        .filter(|m| m.limit > 0)
        .map(|m| m.committed as f64 * 100.0 / m.limit as f64);
    Some(
        if used >= threshold.clamp(70, 99) as f64
            && (used >= 95.0 || commit.is_some_and(|c| c >= 90.0))
        {
            "high"
        } else if used >= threshold.clamp(70, 99) as f64 || commit.is_some_and(|c| c >= 90.0) {
            "watch"
        } else {
            "normal"
        },
    )
}
#[cfg(windows)]
pub(crate) fn times() -> Option<Times> {
    use windows_sys::Win32::{
        Foundation::FILETIME,
        System::{SystemInformation::GROUP_AFFINITY, Threading::*},
    };
    fn read() -> Option<Times> {
        let ticks = |t: FILETIME| ((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64;
        let (mut idle, mut kernel, mut user) = (
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
        );
        if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0 {
            return None;
        }
        Some(Times {
            idle: ticks(idle),
            kernel: ticks(kernel),
            user: ticks(user),
        })
    }
    let count = unsafe { GetActiveProcessorGroupCount() };
    if count <= 1 || unsafe { GetActiveProcessorCount(u16::MAX) } <= 64 {
        return read();
    }
    // Windows exposes the primary group's counters on large machines. Use a
    // short-lived measuring thread so the caller's affinity never changes.
    std::thread::Builder::new()
        .name("cmw-processor-groups".into())
        .spawn(move || {
            let mut total = Times::default();
            for group in 0..count {
                let mut ok = false;
                for index in 0..usize::BITS {
                    let info = GROUP_AFFINITY {
                        Group: group,
                        Mask: 1usize << index,
                        ..Default::default()
                    };
                    if unsafe {
                        SetThreadGroupAffinity(GetCurrentThread(), &info, std::ptr::null_mut())
                    } != 0
                    {
                        ok = true;
                        break;
                    }
                }
                if !ok {
                    return None;
                }
                let t = read()?;
                total.idle = total.idle.checked_add(t.idle)?;
                total.user = total.user.checked_add(t.user)?;
                total.kernel = total.kernel.checked_add(t.kernel)?;
            }
            Some(total)
        })
        .ok()?
        .join()
        .ok()?
}
#[cfg(windows)]
pub(super) fn memory() -> Option<Memory> {
    use std::{ffi::c_void, mem::size_of};
    use windows_sys::Win32::System::ProcessStatus::*;
    unsafe extern "system" fn collect(
        raw: *mut c_void,
        p: *mut ENUM_PAGE_FILE_INFORMATION,
        _: *const u16,
    ) -> i32 {
        if p.is_null() || raw.is_null() {
            return 0;
        }
        let pages = &mut *raw.cast::<Pages>();
        pages.count += 1;
        pages.total = pages.total.saturating_add((*p).TotalSize as u64);
        pages.used = pages.used.saturating_add((*p).TotalInUse as u64);
        1
    }
    let mut info = PERFORMANCE_INFORMATION::default();
    if unsafe { GetPerformanceInfo(&mut info, size_of::<PERFORMANCE_INFORMATION>() as u32) } == 0
        || info.PageSize == 0
    {
        return None;
    }
    let bytes = |n: usize| (n as u64).saturating_mul(info.PageSize as u64);
    let mut pages = Pages::default();
    let ok = unsafe { EnumPageFilesW(Some(collect), std::ptr::addr_of_mut!(pages).cast()) } != 0;
    pages.total = pages.total.saturating_mul(info.PageSize as u64);
    pages.used = pages.used.saturating_mul(info.PageSize as u64);
    Some(Memory {
        committed: bytes(info.CommitTotal),
        limit: bytes(info.CommitLimit),
        peak: bytes(info.CommitPeak),
        system_cache: bytes(info.SystemCache),
        paged_pool: bytes(info.KernelPaged),
        nonpaged_pool: bytes(info.KernelNonpaged),
        pagefiles: ok.then_some(pages),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn idle_is_not_double_counted_and_tenths_sum_to_a_hundred() {
        let t = Times {
            user: 1,
            kernel: 2,
            idle: 1,
        }
        .delta(Times::default())
        .unwrap();
        assert_eq!((t.user, t.kernel, t.idle), (33.3, 33.3, 33.4));
        assert_eq!(
            Times {
                user: 0,
                kernel: 8,
                idle: 8
            }
            .delta(Times::default())
            .unwrap()
            .idle,
            100.0
        );
        for i in 0..50 {
            let t = Times {
                user: 17,
                kernel: 87,
                idle: i,
            }
            .delta(Times::default())
            .unwrap();
            assert!((t.user + t.kernel + t.idle - 100.0).abs() < 0.00001)
        }
        assert!(Times {
            idle: 1,
            ..Default::default()
        }
        .delta(Times::default())
        .is_none());
        assert!(Times::default().delta(Times::default()).is_none());
    }
    #[test]
    fn caches_do_not_trigger_memory_pressure() {
        let mut data = Memory {
            system_cache: 970,
            committed: 500,
            limit: 2000,
            ..Default::default()
        };
        assert_eq!(pressure(1000, 500, Some(&data), 90), Some("normal"));
        data.committed = 1900;
        assert_eq!(pressure(1000, 500, Some(&data), 90), Some("watch"));
        assert_eq!(pressure(1000, 90, Some(&data), 90), Some("high"));
        assert_eq!(pressure(1000, 90, None, 90), Some("watch"));
        assert_eq!(pressure(0, 0, None, 90), None);
    }
}
