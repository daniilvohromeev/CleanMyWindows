#![cfg(windows)]

use std::sync::atomic::{AtomicUsize, Ordering};
use tray_icon::{
    menu::{Menu, MenuItem},
    Icon, MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            EndMenu, SendMessageW, WM_INITMENUPOPUP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_RBUTTONDOWN,
            WM_RBUTTONUP,
        },
    },
};

static MENUS: AtomicUsize = AtomicUsize::new(0);

unsafe extern "system" fn observe_menu(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    if msg == WM_INITMENUPOPUP {
        MENUS.fetch_add(1, Ordering::SeqCst);
        // This thread owns the fixture and its popup. No menu command is selected.
        unsafe {
            EndMenu();
        }
    }
    unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
}

#[test]
#[ignore = "Opens a temporary tray icon and menu on an interactive Windows desktop"]
fn tray_dispatches_button_events_and_opens_one_context_menu() {
    let image = Icon::from_rgba([15, 110, 220, 255].repeat(16 * 16), 16, 16).unwrap();
    let menu = Menu::new();
    menu.append(&MenuItem::new("Show widget", true, None))
        .unwrap();
    let icon = TrayIconBuilder::new()
        .with_tooltip("CleanMyWindows UI test")
        .with_icon(image)
        .with_menu_on_left_click(false)
        .with_menu_on_right_click(true)
        .with_menu(Box::new(menu))
        .build()
        .unwrap();
    let hwnd = icon.window_handle();
    assert!(!hwnd.is_null());
    println!("Test icon bounds {:?}", icon.rect());
    // The pinned tray-icon 0.27.0 backend registers this message with the shell.
    // Send it only to our own test icon on the creating thread.
    const TRAY_CALLBACK: u32 = 6002;
    unsafe {
        assert_ne!(SetWindowSubclass(hwnd, Some(observe_menu), 1, 0), 0);
        for event in [WM_LBUTTONDOWN, WM_LBUTTONUP, WM_RBUTTONDOWN, WM_RBUTTONUP] {
            SendMessageW(hwnd, TRAY_CALLBACK, 0, event as isize);
            let clicks = usize::from(event == WM_RBUTTONUP);
            assert_eq!(MENUS.load(Ordering::SeqCst), clicks);
        }
        assert_ne!(RemoveWindowSubclass(hwnd, Some(observe_menu), 1), 0);
    }
    let buttons: Vec<_> = TrayIconEvent::receiver()
        .try_iter()
        .filter_map(|event| match event {
            TrayIconEvent::Click {
                button,
                button_state,
                position,
                rect,
                ..
            } => {
                if rect.size.width == 0 && rect.size.height == 0 {
                    assert_eq!(rect.position, position);
                }
                Some((button, button_state))
            }
            _ => None,
        })
        .collect();
    use MouseButton::{Left, Right};
    use MouseButtonState::{Down, Up};
    assert_eq!(
        buttons,
        [(Left, Down), (Left, Up), (Right, Down), (Right, Up)]
    );
    println!("PASS four button events, one native popup on right release only");
}
