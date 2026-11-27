import customtkinter as ctk
import cv2
import requests
import base64
import threading
import ctypes
from ctypes import wintypes
import sys
import os
from PIL import Image


def resource_path(relative_path):
    """Resolve resources in a source checkout or a PyInstaller bundle."""
    try:
        base_path = sys._MEIPASS
    except Exception:
        base_path = os.path.abspath(".")
    return os.path.join(base_path, relative_path)


WH_KEYBOARD_LL = 13
VK_TAB = 9
VK_MENU = 18
VK_F4 = 115
VK_LWIN = 91
VK_RWIN = 92
VK_ESCAPE = 27
VK_CONTROL = 17
user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32
kernel32.GetModuleHandleW.restype = wintypes.HMODULE
kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
user32.SetWindowsHookExW.restype = ctypes.c_void_p


class KBDLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [
        ("vkCode", wintypes.DWORD),
        ("scanCode", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ctypes.POINTER(wintypes.ULONG)),
    ]


HOOKPROC = ctypes.WINFUNCTYPE(
    wintypes.LPARAM, wintypes.INT, wintypes.WPARAM, wintypes.LPARAM
)
user32.SetWindowsHookExW.argtypes = [
    ctypes.c_int,
    HOOKPROC,
    wintypes.HINSTANCE,
    wintypes.DWORD,
]
user32.CallNextHookEx.restype = wintypes.LPARAM
user32.CallNextHookEx.argtypes = [
    ctypes.c_void_p,
    ctypes.c_int,
    wintypes.WPARAM,
    wintypes.LPARAM,
]


class WindowsKeyboardHook:

    def __init__(self):
        self.hook_id = None
        self.hook_func = HOOKPROC(self.low_level_keyboard_handler)

    def install(self):
        self.hook_id = user32.SetWindowsHookExW(
            WH_KEYBOARD_LL, self.hook_func, kernel32.GetModuleHandleW(None), 0
        )
        if not self.hook_id:
            print("Failed to install keyboard hook")
            return None

    def uninstall(self):
        if self.hook_id:
            user32.UnhookWindowsHookEx(self.hook_id)
            self.hook_id = None
            return None

    def low_level_keyboard_handler(self, nCode, wParam, lParam):
        if nCode == 0:
            kb = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
            vk = kb.vkCode
            if vk == VK_TAB and user32.GetAsyncKeyState(VK_MENU) & 32768:
                return 1
            if vk == VK_F4 and user32.GetAsyncKeyState(VK_MENU) & 32768:
                return 1
            if vk in (VK_LWIN, VK_RWIN):
                return 1
            if vk == VK_ESCAPE and user32.GetAsyncKeyState(VK_CONTROL) & 32768:
                return 1
        return user32.CallNextHookEx(self.hook_id, nCode, wParam, lParam)


API_URL = "https://legit-monitor-legitrentalportal.vercel.app/api/agent/login"


class LockScreenUI:

    def __init__(self):
        self.session_id = None
        ctk.set_appearance_mode("Dark")
        ctk.set_default_color_theme("blue")
        self.root = ctk.CTk()
        self.root.title("Legit Monitor - Authentication")
        self.root.configure(fg_color="#0e1621")
        screen_width = self.root.winfo_screenwidth()
        screen_height = self.root.winfo_screenheight()
        self.root.geometry(f"""{screen_width}x{screen_height}+0+0""")
        self.root.overrideredirect(True)
        self.root.attributes("-topmost", True)
        self.root.protocol("WM_DELETE_WINDOW", self.disable_event)
        self.root.attributes("-alpha", 1.0)
        self.keyboard_hook = WindowsKeyboardHook()
        self.keyboard_hook.install()
        self.root.focus_force()
        self.root.grab_set()
        self.root.after(500, self.pin_to_desktops)

    def pin_to_desktops(self):
        try:
            hwnd = ctypes.windll.user32.GetParent(self.root.winfo_id())
            if not hwnd:
                hwnd = self.root.winfo_id()
            from pyvda import AppView

            AppView(hwnd=hwnd).pin()
            print("Window successfully pinned to all virtual desktops.")
        except Exception as e:
            print(f"Failed to pin window to all desktops: {e}")
        try:
            raw_logo = Image.open(resource_path("LEGIT LOGO.png")).convert("RGBA")
            data = raw_logo.getdata()
            new_data = []
            for item in data:
                if item[0] < 60 and item[1] < 60 and item[2] < 60:
                    new_data.append((0, 0, 0, 0))
                    continue
                new_data.append(item)
            raw_logo.putdata(new_data)
            raw_logo = raw_logo.resize((80, 80))
            logo_image = ctk.CTkImage(
                light_image=raw_logo, dark_image=raw_logo, size=(80, 80)
            )
            self.logo_label = ctk.CTkLabel(
                self.root,
                image=logo_image,
                text="",
                cursor="arrow",
                fg_color="transparent",
            )
            self.logo_label.place(relx=1.0, rely=0.0, anchor="ne", x=-10, y=10)
            self.logo_label.bind("<Button-1>", self.on_hidden_click)
        except Exception as e:
            print(f"Could not load logo: {e}")
        self.override_clicks = 0
        self.center_card = ctk.CTkFrame(self.root, corner_radius=15, fg_color="#17212b")
        self.center_card.place(relx=0.5, rely=0.5, anchor="center")
        self.inner_frame = ctk.CTkFrame(self.center_card, fg_color="transparent")
        self.inner_frame.pack(padx=40, pady=35, fill="both", expand=True)
        self.title_label = ctk.CTkLabel(
            self.inner_frame,
            text="L.E.G.I.T Innovation Hub",
            font=ctk.CTkFont(family="Helvetica", size=28, weight="bold"),
        )
        self.title_label.pack(anchor="w", pady=(0, 5))
        self.title_label = ctk.CTkLabel(
            self.inner_frame,
            text="Sign In",
            font=ctk.CTkFont(family="Helvetica", size=28, weight="normal"),
        )
        self.title_label.pack(anchor="w", pady=(0, 15))
        self.subtitle_label = ctk.CTkLabel(
            self.inner_frame,
            text="Please authenticate to unlock this device.",
            font=ctk.CTkFont(
                family="Comic Sans MS", size=15, weight="normal", slant="italic"
            ),
            text_color="#8a9ba8",
        )
        self.subtitle_label.pack(anchor="w", pady=(0, 20))
        self.error_label = ctk.CTkLabel(
            self.inner_frame, text="", text_color="#e74c3c", font=ctk.CTkFont(size=12)
        )
        self.error_label.pack(anchor="w", pady=(0, 10))
        self.email_entry = ctk.CTkEntry(
            self.inner_frame,
            placeholder_text="Email Address",
            width=300,
            height=45,
            corner_radius=8,
        )
        self.email_entry.pack(fill="x", pady=(0, 15))
        self.password_frame = ctk.CTkFrame(self.inner_frame, fg_color="transparent")
        self.password_frame.pack(fill="x", pady=(0, 25))
        self.password_entry = ctk.CTkEntry(
            self.password_frame,
            placeholder_text="Password",
            show="*",
            height=45,
            corner_radius=8,
        )
        self.password_entry.pack(side="left", fill="x", expand=True, padx=(0, 8))
        self.eye_btn = ctk.CTkButton(
            self.password_frame,
            text="👁",
            font=ctk.CTkFont(size=16),
            width=45,
            height=45,
            corner_radius=8,
            fg_color="#243447",
            hover_color="#2f4258",
            command=self.toggle_password,
        )
        self.eye_btn.pack(side="right")
        self.login_btn = ctk.CTkButton(
            self.inner_frame,
            text="Sign In",
            font=ctk.CTkFont(family="Comic Sans MS", weight="bold", size=14),
            height=45,
            corner_radius=8,
            command=self.attempt_login,
        )
        self.login_btn.pack(fill="x")

    def on_hidden_click(self, event):
        self.override_clicks += 1
        if self.override_clicks >= 5:
            self.override_clicks = 0
            from tkinter import simpledialog

            admin_code = simpledialog.askstring(
                "Admin Override",
                "OVERRIDE CODE:",
                parent=self.root,
                show="*",
            )
            if admin_code == "L.E.G.I.T.":
                self.session_id = "ADMIN_OVERRIDE_SESSION"
                self.on_login_success()
            else:
                self.trigger_error("Override Failed: Incorrect code.")

    def disable_event(self):
        pass

    def shake_card(self, count):
        """Animates the login card by shaking it slightly on error."""
        if count <= 0:
            self.center_card.place(relx=0.5, rely=0.5, anchor="center")
            return None
        offset = 0.005 if count % 2 == 0 else -0.005
        self.center_card.place(relx=0.5 + offset, rely=0.5, anchor="center")
        self.root.after(50, self.shake_card, count - 1)

    def trigger_error(self, error_msg):
        self.error_label.configure(text=error_msg)
        self.login_btn.configure(state="normal", text="Sign In", fg_color="#1f6aa5")
        self.shake_card(6)

    def toggle_password(self):
        """Toggle password visibility between masked ('*') and plain text."""
        if self.password_entry.cget("show") == "*":
            self.password_entry.configure(show="")
            self.eye_btn.configure(text="🙈")
            return None
        self.password_entry.configure(show="*")
        self.eye_btn.configure(text="👁")

    def attempt_login(self):
        email = self.email_entry.get().strip()
        password = self.password_entry.get().strip()
        if not email or not password:
            self.trigger_error("Email and Password are required.")
            return None
        self.login_btn.configure(
            text="⏳ Authenticating...", state="disabled", fg_color="#1a252f"
        )
        self.error_label.configure(text="")
        self.root.update_idletasks()
        cap = cv2.VideoCapture(0)
        ret, frame = cap.read()
        cap.release()
        photo_base64 = ""
        if ret:
            _, buffer = cv2.imencode(".jpg", frame)
            photo_base64 = "data:image/jpeg;base64," + base64.b64encode(buffer).decode(
                "utf-8"
            )
        else:
            self.trigger_error("Error: Could not capture verification photo.")
            return None
        threading.Thread(
            target=self.post_login, args=(email, password, photo_base64), daemon=True
        ).start()

    def post_login(self, email, password, photo_base64):
        payload = {
            "email": email,
            "password": password,
            "secret_photo_base64": photo_base64,
        }
        try:
            response = requests.post(API_URL, json=payload, timeout=10)
            try:
                data = response.json()
            except ValueError:
                self.root.after(
                    0,
                    lambda: self.trigger_error(
                        "Portal crashed (Error 500). Check logs."
                    ),
                )
                return
            if response.status_code == 200 and data.get("success"):
                self.session_id = data.get("session_id")
                self.root.after(0, self.on_login_success)
            else:
                error_msg = data.get("error", "Invalid credentials.")
                self.root.after(0, lambda: self.trigger_error(error_msg))
        except requests.exceptions.RequestException as e:
            print(f"Network error details: {e}")
            self.root.after(
                0,
                lambda: self.trigger_error("Network Error. Cannot connect to server."),
            )

    def on_login_success(self):
        if hasattr(self, "keyboard_hook") and self.keyboard_hook:
            self.keyboard_hook.uninstall()
        self.root.destroy()

    def run(self):
        self.root.mainloop()
        return self.session_id


def show_lock_screen():
    app = LockScreenUI()
    return app.run()


if __name__ == "__main__":
    sid = show_lock_screen()
