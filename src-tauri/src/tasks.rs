use serde::Serialize;

#[derive(Serialize, Default)]
pub struct Task {
    pub id: String,
    pub pid: u32,
    #[serde(skip)]
    parent: u32,
    pub name: String,
    pub path: String,
    pub size: Option<u64>,
    pub cpu: Option<f64>,
    pub closable: bool,
    pub hung: bool,
    #[serde(skip)]
    ticks: Option<u64>,
}
#[derive(Default)]
pub struct Monitor {
    last: Option<(u64, std::collections::HashMap<String, u64>)>,
}
impl Monitor {
    pub fn refresh(&mut self) -> Result<Vec<Task>, String> {
        let (total, mut list) = snapshot()?;
        if let Some((then, old)) = &self.last {
            for task in &mut list {
                if let (Some(t), Some(p)) = (task.ticks, old.get(&task.id)) {
                    if *then > 0 && total > *then && t >= *p {
                        task.cpu = Some((100. * (t - p) as f64 / (total - then) as f64).min(100.))
                    }
                }
            }
        }
        self.last = Some((
            total,
            list.iter()
                .filter_map(|t| Some((t.id.clone(), t.ticks?)))
                .collect(),
        ));
        Ok(list)
    }
}
pub fn own_memory() -> Option<u64> {
    let (_, tasks) = snapshot().ok()?;
    let me = std::process::id();
    let mut include = std::collections::HashSet::from([me]);
    loop {
        let before = include.len();
        for t in &tasks {
            if include.contains(&t.parent) && t.name.eq_ignore_ascii_case("msedgewebview2.exe") {
                include.insert(t.pid);
            }
        }
        if before == include.len() {
            break;
        }
    }
    let mut total = 0u64;
    for t in tasks.iter().filter(|t| include.contains(&t.pid)) {
        total = total.checked_add(t.size?)?;
    }
    (total > 0).then_some(total)
}
#[cfg(not(windows))]
pub fn snapshot() -> Result<(u64, Vec<Task>), String> {
    Err("Требуется Windows".into())
}
#[cfg(not(windows))]
pub fn close(_: &str) -> Result<(), String> {
    Err("Требуется Windows".into())
}
#[cfg(windows)]
pub use native::{close, snapshot};

#[cfg(windows)]
mod native {
    use super::*;
    use std::{
        collections::HashMap,
        mem::{size_of, zeroed},
        ptr::null_mut,
    };
    use windows_sys::Win32::{
        Foundation::{CloseHandle, FILETIME, HANDLE, HWND, INVALID_HANDLE_VALUE},
        Security::{EqualSid, GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER},
        System::{
            Diagnostics::ToolHelp::*, ProcessStatus::*, RemoteDesktop::ProcessIdToSessionId,
            Threading::*,
        },
        UI::WindowsAndMessaging::*,
    };
    struct Handle(HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
    type Windows = HashMap<u32, Vec<HWND>>;
    unsafe extern "system" fn collect(hwnd: HWND, data: isize) -> i32 {
        if IsWindowVisible(hwnd) != 0
            && GetWindow(hwnd, GW_OWNER).is_null()
            && GetWindowTextLengthW(hwnd) > 0
        {
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            (*(data as *mut Windows)).entry(pid).or_default().push(hwnd)
        }
        1
    }
    fn windows() -> Windows {
        let mut map = Windows::new();
        unsafe {
            EnumWindows(Some(collect), &mut map as *mut Windows as isize);
        }
        map
    }
    fn ticks(t: FILETIME) -> u64 {
        (t.dwHighDateTime as u64) << 32 | t.dwLowDateTime as u64
    }
    fn user(handle: HANDLE) -> Option<Vec<usize>> {
        unsafe {
            let mut token = null_mut();
            if OpenProcessToken(handle, TOKEN_QUERY, &mut token) == 0 {
                return None;
            }
            let token = Handle(token);
            let mut bytes = 0;
            GetTokenInformation(token.0, TokenUser, null_mut(), 0, &mut bytes);
            if bytes < size_of::<TOKEN_USER>() as u32 || bytes > 65536 {
                return None;
            }
            let mut buf = vec![0usize; (bytes as usize).div_ceil(size_of::<usize>())];
            if GetTokenInformation(
                token.0,
                TokenUser,
                buf.as_mut_ptr().cast(),
                bytes,
                &mut bytes,
            ) == 0
            {
                return None;
            }
            Some(buf)
        }
    }
    fn same_user(h: HANDLE) -> bool {
        unsafe {
            let (Some(a), Some(b)) = (user(GetCurrentProcess()), user(h)) else {
                return false;
            };
            EqualSid(
                (*(a.as_ptr() as *const TOKEN_USER)).User.Sid,
                (*(b.as_ptr() as *const TOKEN_USER)).User.Sid,
            ) != 0
        }
    }
    fn can_close(handle: HANDLE, pid: u32, path: &str) -> bool {
        let lower = path.to_lowercase();
        let Some(root) = std::env::var("SystemRoot").ok() else {
            return false;
        };
        if pid <= 4
            || pid == std::process::id()
            || lower.is_empty()
            || lower.starts_with(&root.to_lowercase())
            || lower.contains("cleanmywindows")
            || lower.ends_with("msedgewebview2.exe")
        {
            return false;
        }
        unsafe {
            let (mut me, mut target, mut critical) = (0, 0, 1);
            ProcessIdToSessionId(std::process::id(), &mut me) != 0
                && ProcessIdToSessionId(pid, &mut target) != 0
                && target == me
                && me > 0
                && IsProcessCritical(handle, &mut critical) != 0
                && critical == 0
                && same_user(handle)
        }
    }
    fn describe(pid: u32, name: String, open: bool) -> Task {
        let mut task = Task {
            pid,
            name,
            id: format!("{pid}:unknown"),
            ..Default::default()
        };
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return task;
            }
            let h = Handle(h);
            let mut buffer = [0u16; 2048];
            let mut len = buffer.len() as u32;
            if QueryFullProcessImageNameW(h.0, 0, buffer.as_mut_ptr(), &mut len) != 0 {
                task.path = String::from_utf16_lossy(&buffer[..len as usize])
            }
            let mut m: PROCESS_MEMORY_COUNTERS = zeroed();
            let cb = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            if K32GetProcessMemoryInfo(h.0, &mut m, cb) != 0 {
                task.size = Some(m.WorkingSetSize as u64)
            }
            let (mut birth, mut exit, mut kernel, mut usr) =
                (zeroed(), zeroed(), zeroed(), zeroed());
            if GetProcessTimes(h.0, &mut birth, &mut exit, &mut kernel, &mut usr) != 0 {
                task.id = format!("{pid}:{}", ticks(birth));
                task.ticks = Some(ticks(kernel) + ticks(usr));
                task.closable = open && can_close(h.0, pid, &task.path);
            }
        }
        task
    }
    pub fn snapshot() -> Result<(u64, Vec<Task>), String> {
        let mut tasks = vec![];
        let open = windows();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE {
                return Err("Список процессов недоступен".into());
            }
            let snap = Handle(snap);
            let mut e: PROCESSENTRY32W = zeroed();
            e.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            let mut ok = Process32FirstW(snap.0, &mut e);
            while ok != 0 {
                let n = e
                    .szExeFile
                    .iter()
                    .position(|v| *v == 0)
                    .unwrap_or(e.szExeFile.len());
                let pid = e.th32ProcessID;
                if pid != 0 {
                    let mut row = describe(
                        pid,
                        String::from_utf16_lossy(&e.szExeFile[..n]),
                        open.contains_key(&pid),
                    );
                    row.parent = e.th32ParentProcessID;
                    row.hung = row.closable
                        && open.get(&pid).is_some_and(|windows| {
                            windows.iter().any(|&h| IsHungAppWindow(h) != 0)
                        });
                    tasks.push(row)
                }
                ok = Process32NextW(snap.0, &mut e)
            }
            let total = crate::monitor::counters::times()
                .map(|t| t.kernel.saturating_add(t.user))
                .unwrap_or_default();
            Ok((total, tasks))
        }
    }
    pub fn close(id: &str) -> Result<(), String> {
        let err = "Окно уже закрыто или процесс защищён";
        let pid = id
            .split(':')
            .next()
            .and_then(|s| s.parse::<u32>().ok())
            .ok_or(err)?;
        let task = describe(pid, String::new(), true);
        if task.id != id || !task.closable {
            return Err(err.into());
        }
        let mut sent = false;
        for hwnd in windows().remove(&pid).unwrap_or_default() {
            unsafe {
                let mut current = 0;
                GetWindowThreadProcessId(hwnd, &mut current);
                if current == pid
                    && describe(pid, String::new(), true).id == id
                    && PostMessageW(hwnd, WM_CLOSE, 0, 0) != 0
                {
                    sent = true
                }
            }
        }
        if sent {
            Ok(())
        } else {
            Err("Не удалось запросить закрытие окна".into())
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn includes_but_never_closes_self() {
        let mut m = Monitor::default();
        let first = m.refresh().unwrap();
        let task = first.iter().find(|t| t.pid == std::process::id()).unwrap();
        assert!(!task.closable);
        assert!(close(&task.id).is_err());
        assert!(close("4294967295:unknown").is_err());
        std::thread::sleep(std::time::Duration::from_millis(80));
        assert!(m
            .refresh()
            .unwrap()
            .iter()
            .all(|t| t.cpu.is_none_or(|v| (0.0..=100.0).contains(&v))));
    }
}
