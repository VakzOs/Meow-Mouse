// Assistant d'entrées Windows pour les scripts Lua de Pulsar-Vak.
// Compilé à la volée par PowerShell (Add-Type), aucun outil à installer.
//
// Boutons lus en Raw Input (copie des événements, hors du trajet de la souris :
// aucun retard ajouté, même à 8000 Hz). Le crochet souris global, lui, n'est
// installé que s'il faut bloquer quelque chose : un bouton (script Lua) ou la
// molette pendant la loupe SCOPE/VAK.
//
// Sortie (une ligne par événement) :
//   ready                      prêt
//   D <L|R|M|X1|X2>            bouton physique appuyé (clics simulés ignorés)
//   U <L|R|M|X1|X2>            bouton physique relâché
//   r <id> <a> <b>             réponse à une question
// Entrée (une commande par ligne) :
//   k d|u <scancode> <ext>     touche          m d|u <bouton>   bouton
//   mm <dx> <dy>               relatif         ma <x> <y> <virt> absolu 0..65535
//   mw <crans>                 molette
//   sp <1..20>                 vitesse du pointeur    sr   rétablit la vitesse d'origine
//   b <boutons séparés par des virgules ou ->  boutons dont le clic d'origine est bloqué
//   q <id> pos|vpos|key|lock|speed <vk>        question
//   zc <taille px> <facteur> <c|s> <R|M|X1|X2|-> <hold|toggle> <molette 0|1>   loupe native (SCOPE/VAK)
//   za 0|1   loupe armée (le bouton choisi l'ouvre)   zs 0|1   ouvre / ferme
//   zr <hwnd> [hwnd…]   fenêtres exclues du grossissement (contour, réticule)
//   pm 0|1   mesure de la fréquence d'envoi réelle (TEST/VAK)
// Sortie de la mesure, toutes les 250 ms pendant les mouvements :
//   P <rapports> <moyenne µs> <min µs> <max µs> <écart type µs>
// Sortie supplémentaire :  Z 0|1   loupe fermée / ouverte
using System;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Threading;

public static class PvInput
{
    delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public POINT pt; }
    [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public uint mouseData, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }

    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int idHook, HookProc fn, IntPtr hMod, uint threadId);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hhk);
    [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, uint count, uint size);
    [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr hRawInput, uint command, IntPtr data, ref uint size, uint headerSize);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG m);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG m);

    delegate IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] struct RAWINPUTDEVICE { public ushort usUsagePage, usUsage; public uint dwFlags; public IntPtr hwndTarget; }
    [StructLayout(LayoutKind.Sequential)] struct RAWINPUTHEADER { public uint dwType, dwSize; public IntPtr hDevice, wParam; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASSEX
    {
        public uint cbSize, style; public WndProc lpfnWndProc; public int cbClsExtra, cbWndExtra;
        public IntPtr hInstance, hIcon, hCursor, hbrBackground; public string lpszMenuName, lpszClassName; public IntPtr hIconSm;
    }
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hWnd, uint min, uint max);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern short GetKeyState(int vk);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action, uint param, ref int value, uint winIni);
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfo")] static extern bool SystemParametersInfoSet(uint action, uint param, IntPtr value, uint winIni);

    const uint SPI_GETMOUSESPEED = 0x70, SPI_SETMOUSESPEED = 0x71, SPIF_SENDCHANGE = 0x2;
    static int originalSpeed = -1; // vitesse avant le premier SetMouseSpeed du script

    static int GetSpeed()
    {
        int v = 0;
        SystemParametersInfo(SPI_GETMOUSESPEED, 0, ref v, 0);
        return v;
    }

    // Sans SPIF_UPDATEINIFILE : rien n'est enregistré dans le profil Windows.
    static void SetSpeed(int v)
    {
        SystemParametersInfoSet(SPI_SETMOUSESPEED, 0, (IntPtr)v, SPIF_SENDCHANGE);
    }

    static HookProc hookProc; // gardé en vie (sinon le ramasse-miettes le libère)
    static WndProc rawProc;   // idem
    static IntPtr hook = IntPtr.Zero, rawWnd = IntPtr.Zero, rawBuf = IntPtr.Zero;
    static bool rawOk; // Raw Input en place : le crochet ne sert plus qu'à bloquer
    const uint WM_INPUT = 0xFF, WM_HOOK = 0x8010;
    static volatile int blockMask; // 2=R 4=M 8=X1 16=X2 (le clic gauche n'est jamais bloqué)
    static readonly BlockingCollection<string> output = new BlockingCollection<string>();

    const int WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_RBUTTONDOWN = 0x204, WM_RBUTTONUP = 0x205;
    const int WM_MBUTTONDOWN = 0x207, WM_MBUTTONUP = 0x208, WM_XBUTTONDOWN = 0x20B, WM_XBUTTONUP = 0x20C;

    static int Bit(string b)
    {
        switch (b) { case "R": return 2; case "M": return 4; case "X1": return 8; case "X2": return 16; default: return 0; }
    }

    /** Crochet souris : installé seulement pour bloquer (bouton d'un script, molette de la loupe). */
    static IntPtr MouseHook(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            int msg = (int)wParam;
            if (msg != 0x200) // pas les déplacements : rapide même à 8000 Hz
            {
                var h = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                if ((h.flags & 1) == 0) // LLMHF_INJECTED : ignorer les clics simulés
                {
                    // Molette pendant la loupe : change le grossissement, sans l'envoyer au jeu.
                    if (msg == 0x20A && PvMag.OnWheel((short)(h.mouseData >> 16))) return (IntPtr)1;
                    string b = null; bool down = false;
                    switch (msg)
                    {
                        case WM_LBUTTONDOWN: b = "L"; down = true; break;
                        case WM_LBUTTONUP: b = "L"; break;
                        case WM_RBUTTONDOWN: b = "R"; down = true; break;
                        case WM_RBUTTONUP: b = "R"; break;
                        case WM_MBUTTONDOWN: b = "M"; down = true; break;
                        case WM_MBUTTONUP: b = "M"; break;
                        case WM_XBUTTONDOWN: b = (h.mouseData >> 16) == 1 ? "X1" : "X2"; down = true; break;
                        case WM_XBUTTONUP: b = (h.mouseData >> 16) == 1 ? "X1" : "X2"; break;
                    }
                    if (b != null)
                    {
                        // Un bouton bloqué ici n'arrive jamais au Raw Input : c'est le crochet qui le signale
                        // (et aussi en secours, sans Raw Input).
                        bool blocked = (blockMask & Bit(b)) != 0;
                        if (!rawOk || blocked) Emit(b, down);
                        if (blocked) return (IntPtr)1;
                    }
                }
            }
        }
        return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
    }

    static void Emit(string b, bool down)
    {
        PvMag.OnButton(b, down); // avant tout : ouverture de la loupe sans détour
        output.Add((down ? "D " : "U ") + b);
    }

    // Raw Input : drapeaux usButtonFlags (RI_MOUSE_*) dans l'ordre appui / relâchement.
    static readonly string[] RAW_BUTTONS = { "L", "R", "M", "X1", "X2" };

    static readonly int HDR = Marshal.SizeOf(typeof(RAWINPUTHEADER));

    static void OnRawInput(IntPtr hRaw)
    {
        uint size = 128;
        if (GetRawInputData(hRaw, 0x10000003, rawBuf, ref size, (uint)HDR) == unchecked((uint)-1)) return; // RID_INPUT
        // Lectures directes (pas d'objet par message : jusqu'à 8000 messages par seconde).
        if (Marshal.ReadInt32(rawBuf, 0) != 0) return; // RAWINPUTHEADER.dwType : pas une souris
        IntPtr device = Marshal.ReadIntPtr(rawBuf, 8); // RAWINPUTHEADER.hDevice
        if (device == IntPtr.Zero) return; // clic simulé (SendInput)
        if (measuring && (Marshal.ReadInt32(rawBuf, HDR + 12) != 0 || Marshal.ReadInt32(rawBuf, HDR + 16) != 0)) Measure(device); // lLastX / lLastY
        int flags = (ushort)Marshal.ReadInt16(rawBuf, HDR + 4); // RAWMOUSE.usButtonFlags
        for (int i = 0; i < RAW_BUTTONS.Length; i++)
        {
            if ((flags & (1 << (2 * i))) != 0) Emit(RAW_BUTTONS[i], true);
            if ((flags & (1 << (2 * i + 1))) != 0) Emit(RAW_BUTTONS[i], false);
        }
    }

    // ── Mesure de la fréquence d'envoi réelle (TEST/VAK) ──
    // Intervalle entre deux rapports de mouvement du même appareil, horloge
    // haute résolution ; les pauses (> 50 ms) ne comptent pas.
    static volatile bool measuring;
    static readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();
    static readonly object pollGate = new object();
    static IntPtr pollDevice = IntPtr.Zero;
    static long lastTicks, pollN;
    static double pollSum, pollSq, pollMin = double.MaxValue, pollMax;
    static Timer pollTimer;

    static void Measure(IntPtr device)
    {
        long now = clock.ElapsedTicks;
        lock (pollGate)
        {
            if (device != pollDevice) { pollDevice = device; lastTicks = now; return; }
            double us = (now - lastTicks) * 1e6 / System.Diagnostics.Stopwatch.Frequency;
            lastTicks = now;
            if (us <= 0 || us > 50000) return;
            pollN++;
            pollSum += us;
            pollSq += us * us;
            if (us < pollMin) pollMin = us;
            if (us > pollMax) pollMax = us;
        }
    }

    static void FlushPoll(object state)
    {
        long n; double sum, sq, min, max;
        lock (pollGate)
        {
            n = pollN; sum = pollSum; sq = pollSq; min = pollMin; max = pollMax;
            pollN = 0; pollSum = 0; pollSq = 0; pollMin = double.MaxValue; pollMax = 0;
        }
        if (n < 5) return;
        double mean = sum / n, sd = Math.Sqrt(Math.Max(0, sq / n - mean * mean));
        var ci = System.Globalization.CultureInfo.InvariantCulture;
        output.Add("P " + n + " " + mean.ToString("F1", ci) + " " + min.ToString("F1", ci) + " " + max.ToString("F1", ci) + " " + sd.ToString("F1", ci));
    }

    static void SetMeasuring(bool on)
    {
        lock (pollGate) { pollDevice = IntPtr.Zero; pollN = 0; pollSum = 0; pollSq = 0; pollMin = double.MaxValue; pollMax = 0; }
        measuring = on;
        if (on && pollTimer == null) pollTimer = new Timer(FlushPoll, null, 250, 250);
        if (!on && pollTimer != null) { pollTimer.Dispose(); pollTimer = null; }
    }

    static IntPtr RawWndProc(IntPtr h, uint m, IntPtr w, IntPtr l)
    {
        if (m == WM_INPUT) OnRawInput(l);
        else if (m == WM_HOOK) SetHook(w != IntPtr.Zero);
        return DefWindowProc(h, m, w, l);
    }

    static void SetHook(bool on)
    {
        if (on && hook == IntPtr.Zero)
        {
            hook = SetWindowsHookEx(14, hookProc, GetModuleHandle(null), 0);
            if (hook == IntPtr.Zero) output.Add("err hook " + Marshal.GetLastWin32Error());
        }
        else if (!on && hook != IntPtr.Zero)
        {
            UnhookWindowsHookEx(hook);
            hook = IntPtr.Zero;
        }
    }

    /** Crochet seulement s'il faut bloquer : bouton d'un script, ou molette pendant la loupe. */
    public static void RefreshHook()
    {
        bool need = !rawOk || blockMask != 0 || PvMag.WantsWheel;
        if (rawWnd != IntPtr.Zero) PostMessage(rawWnd, WM_HOOK, (IntPtr)(need ? 1 : 0), IntPtr.Zero);
    }

    static void Send(INPUT i)
    {
        SendInput(1, new[] { i }, Marshal.SizeOf(typeof(INPUT)));
    }

    static INPUT Mouse(uint flags, int dx, int dy, uint data)
    {
        var i = new INPUT { type = 0 };
        i.u.mi = new MOUSEINPUT { dx = dx, dy = dy, mouseData = data, dwFlags = flags };
        return i;
    }

    static void Handle(string line)
    {
        var p = line.Trim().Split(' ');
        if (p.Length == 0 || p[0] == "") return;
        switch (p[0])
        {
            case "k":
            {
                uint flags = 0x8; // KEYEVENTF_SCANCODE
                if (p[1] == "u") flags |= 0x2;
                if (p[3] == "1") flags |= 0x1;
                var i = new INPUT { type = 1 };
                i.u.ki = new KEYBDINPUT { wScan = ushort.Parse(p[2]), dwFlags = flags };
                Send(i);
                break;
            }
            case "m":
            {
                bool d = p[1] == "d"; uint flags = 0, data = 0;
                switch (p[2])
                {
                    case "L": flags = d ? 0x2u : 0x4u; break;
                    case "R": flags = d ? 0x8u : 0x10u; break;
                    case "M": flags = d ? 0x20u : 0x40u; break;
                    case "X1": flags = d ? 0x80u : 0x100u; data = 1; break;
                    case "X2": flags = d ? 0x80u : 0x100u; data = 2; break;
                }
                Send(Mouse(flags, 0, 0, data));
                break;
            }
            case "mm": Send(Mouse(0x1, int.Parse(p[1]), int.Parse(p[2]), 0)); break;
            case "ma": Send(Mouse(0x1 | 0x8000 | (p[3] == "1" ? 0x4000u : 0u), int.Parse(p[1]), int.Parse(p[2]), 0)); break;
            case "mw": Send(Mouse(0x800, 0, 0, (uint)(int.Parse(p[1]) * 120))); break;
            case "sp":
            {
                if (originalSpeed < 0) originalSpeed = GetSpeed();
                SetSpeed(Math.Max(1, Math.Min(20, int.Parse(p[1]))));
                break;
            }
            case "sr":
                if (originalSpeed > 0) SetSpeed(originalSpeed);
                originalSpeed = -1;
                break;
            case "b":
            {
                int mask = 0;
                if (p.Length > 1) foreach (var b in p[1].Split(',')) mask |= Bit(b);
                blockMask = mask;
                RefreshHook();
                break;
            }
            case "pm":
                SetMeasuring(p[1] == "1");
                break;
            case "zc": case "za": case "zs": case "zr":
                PvMag.Command(p, output);
                break;
            case "q":
            {
                string id = p[1], what = p[2]; int a = 0, b = 0;
                if (what == "pos" || what == "vpos")
                {
                    POINT pt; GetCursorPos(out pt);
                    bool v = what == "vpos";
                    int x0 = v ? GetSystemMetrics(76) : 0, y0 = v ? GetSystemMetrics(77) : 0;
                    int w = v ? GetSystemMetrics(78) : GetSystemMetrics(0), h = v ? GetSystemMetrics(79) : GetSystemMetrics(1);
                    a = (int)Math.Round((pt.x - x0) * 65535.0 / Math.Max(1, w - 1));
                    b = (int)Math.Round((pt.y - y0) * 65535.0 / Math.Max(1, h - 1));
                }
                else if (what == "key") a = (GetAsyncKeyState(int.Parse(p[3])) & 0x8000) != 0 ? 1 : 0;
                else if (what == "lock") a = (GetKeyState(int.Parse(p[3])) & 1) != 0 ? 1 : 0;
                else if (what == "speed") a = GetSpeed();
                output.Add("r " + id + " " + a + " " + b);
                break;
            }
        }
    }

    public static void Run()
    {
        var writer = new Thread(() => { foreach (var l in output.GetConsumingEnumerable()) { Console.Out.WriteLine(l); Console.Out.Flush(); } });
        writer.IsBackground = true;
        writer.Start();

        var hookThread = new Thread(() =>
        {
            hookProc = MouseHook;
            rawProc = RawWndProc;
            rawBuf = Marshal.AllocHGlobal(128);
            IntPtr inst = GetModuleHandle(null);
            var wc = new WNDCLASSEX { lpfnWndProc = rawProc, hInstance = inst, lpszClassName = "PvRawInput" };
            wc.cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEX));
            RegisterClassEx(ref wc);
            // Fenêtre invisible « message seulement » (parent HWND_MESSAGE) qui reçoit le Raw Input.
            rawWnd = CreateWindowEx(0, "PvRawInput", "PvRawInput", 0, 0, 0, 0, 0, new IntPtr(-3), IntPtr.Zero, inst, IntPtr.Zero);
            var dev = new[] { new RAWINPUTDEVICE { usUsagePage = 1, usUsage = 2, dwFlags = 0x100, hwndTarget = rawWnd } }; // souris, RIDEV_INPUTSINK
            rawOk = rawWnd != IntPtr.Zero && RegisterRawInputDevices(dev, 1, (uint)Marshal.SizeOf(typeof(RAWINPUTDEVICE)));
            if (!rawOk) output.Add("err rawinput " + Marshal.GetLastWin32Error() + " : crochet souris utilisé à la place");
            SetHook(!rawOk);
            if (!rawOk && hook == IntPtr.Zero) return;
            output.Add("ready");
            MSG m;
            while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0)
            {
                TranslateMessage(ref m);
                DispatchMessage(ref m);
            }
        });
        hookThread.IsBackground = true;
        hookThread.Start();

        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            try { Handle(line); } catch (Exception e) { output.Add("err " + e.Message.Replace('\n', ' ')); }
        }
        // Application fermée : rétablir la vitesse du pointeur.
        if (originalSpeed > 0) SetSpeed(originalSpeed);
    }
}


// Loupe native de Windows (Magnification API, celle de l'outil Loupe) pour
// SCOPE/VAK : le grossissement est fait par la composition de l'écran (DWM),
// sans capture ni vidéo, et mis à jour à chaque rafraîchissement (DwmFlush).
// Fenêtre ronde (région), au-dessus de tout, jamais active, clics traversants.
public static class PvMag
{
    delegate IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l);

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public POINT pt; }
    [StructLayout(LayoutKind.Sequential)] struct MAGTRANSFORM { [MarshalAs(UnmanagedType.ByValArray, SizeConst = 9)] public float[] v; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASSEX
    {
        public uint cbSize, style; public WndProc lpfnWndProc; public int cbClsExtra, cbWndExtra;
        public IntPtr hInstance, hIcon, hCursor, hbrBackground; public string lpszMenuName, lpszClassName; public IntPtr hIconSm;
    }

    [DllImport("Magnification.dll")] static extern bool MagInitialize();
    [DllImport("Magnification.dll")] static extern bool MagSetWindowSource(IntPtr h, RECT r);
    [DllImport("Magnification.dll")] static extern bool MagSetWindowTransform(IntPtr h, ref MAGTRANSFORM t);
    [DllImport("Magnification.dll")] static extern bool MagSetWindowFilterList(IntPtr h, int mode, int count, IntPtr[] list);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern int SetWindowRgn(IntPtr h, IntPtr rgn, bool redraw);
    [DllImport("user32.dll")] static extern bool InvalidateRect(IntPtr h, IntPtr r, bool erase);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
    [DllImport("user32.dll")] static extern bool PeekMessage(out MSG m, IntPtr h, uint min, uint max, uint remove);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG m);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG m);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint affinity);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("gdi32.dll")] static extern IntPtr CreateEllipticRgn(int x1, int y1, int x2, int y2);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h);
    [DllImport("dwmapi.dll")] static extern int DwmFlush();
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

    const uint WS_POPUP = 0x80000000, WS_CHILD = 0x40000000, WS_VISIBLE = 0x10000000;
    const uint WS_EX_TOPMOST = 0x8, WS_EX_TRANSPARENT = 0x20, WS_EX_TOOLWINDOW = 0x80, WS_EX_LAYERED = 0x80000, WS_EX_NOACTIVATE = 0x8000000;
    const uint SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40, SWP_NOZORDER = 0x4;
    const uint WM_QUIT = 0x12, WM_SHOW = 0x8001, WM_CFG = 0x8002;
    static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);

    static WndProc proc; // gardé en vie
    static IntPtr host = IntPtr.Zero, mag = IntPtr.Zero;
    static IntPtr[] extra = new IntPtr[0];
    static volatile bool shown, armed, toggleMode, ready;
    static volatile string trigger = "-";
    static int size = 320; static float factor = 2f, baseFactor = 2f; static bool round = true;
    static volatile bool wheel = true;
    static readonly float[] STEPS = { 1.5f, 2f, 3f, 4f, 6f, 8f };
    static BlockingCollection<string> output;
    static readonly object gate = new object();

    public static void Command(string[] p, BlockingCollection<string> o)
    {
        output = o;
        switch (p[0])
        {
            case "zc":
                lock (gate)
                {
                    size = Math.Max(60, int.Parse(p[1]));
                    baseFactor = float.Parse(p[2], System.Globalization.CultureInfo.InvariantCulture);
                    factor = baseFactor;
                    round = p[3] == "c";
                }
                trigger = p[4];
                toggleMode = p[5] == "toggle";
                wheel = p.Length < 7 || p[6] == "1";
                PvInput.RefreshHook();
                Start();
                if (ready) PostMessage(host, WM_CFG, IntPtr.Zero, IntPtr.Zero);
                break;
            case "za":
                armed = p[1] == "1";
                if (!armed && shown) Show(false);
                break;
            case "zs":
                Start();
                Show(p[1] == "1");
                break;
            case "zr":
                var l = new System.Collections.Generic.List<IntPtr>();
                for (int k = 1; k < p.Length; k++) if (p[k] != "") l.Add(new IntPtr(long.Parse(p[k])));
                lock (gate) extra = l.ToArray();
                if (ready) PostMessage(host, WM_CFG, IntPtr.Zero, IntPtr.Zero);
                break;
        }
    }

    /** Appelé par le crochet souris : doit rester très rapide. */
    public static void OnButton(string b, bool down)
    {
        if (!armed || !ready || b != trigger) return;
        if (toggleMode) { if (down) Show(!shown); }
        else Show(down);
    }

    /** Loupe ouverte avec la molette active : le crochet doit intercepter la molette. */
    public static bool WantsWheel { get { return shown && wheel && ready; } }

    /** Cran de molette pendant la loupe : grossissement suivant ou précédent. true = consommé. */
    public static bool OnWheel(int delta)
    {
        if (!shown || !wheel || !ready || delta == 0) return false;
        lock (gate)
        {
            int i = 0;
            while (i < STEPS.Length - 1 && STEPS[i] < factor - 0.01f) i++;
            i = delta > 0 ? Math.Min(STEPS.Length - 1, i + 1) : Math.Max(0, i - 1);
            factor = STEPS[i];
        }
        PostMessage(host, WM_CFG, IntPtr.Zero, IntPtr.Zero);
        return true;
    }

    static void Show(bool on)
    {
        if (shown == on || !ready) return;
        // Chaque ouverture repart du grossissement réglé.
        if (on) lock (gate) factor = baseFactor;
        if (on) PostMessage(host, WM_CFG, IntPtr.Zero, IntPtr.Zero);
        shown = on;
        PostMessage(host, WM_SHOW, (IntPtr)(on ? 1 : 0), IntPtr.Zero);
        PvInput.RefreshHook(); // molette interceptée seulement loupe ouverte
        if (output != null) output.Add(on ? "Z 1" : "Z 0");
    }

    static Thread thread;

    static void Start()
    {
        if (thread != null) return;
        thread = new Thread(Loop);
        thread.IsBackground = true;
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    static void Loop()
    {
        try
        {
            // Coordonnées en pixels réels (écrans à 125 %, 150 %…).
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
            if (!MagInitialize()) { output.Add("err loupe MagInitialize"); return; }
            IntPtr inst = GetModuleHandle(null);
            proc = (h, m, w, l) => DefWindowProc(h, m, w, l);
            var wc = new WNDCLASSEX { lpfnWndProc = proc, hInstance = inst, lpszClassName = "PvScopeVak" };
            wc.cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEX));
            RegisterClassEx(ref wc);
            host = CreateWindowEx(WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                "PvScopeVak", "SCOPE/VAK", WS_POPUP, 0, 0, size, size, IntPtr.Zero, IntPtr.Zero, inst, IntPtr.Zero);
            SetLayeredWindowAttributes(host, 0, 255, 0x2); // LWA_ALPHA : opaque
            mag = CreateWindowEx(0, "Magnifier", "SCOPE/VAK loupe", WS_CHILD | WS_VISIBLE, 0, 0, size, size, host, IntPtr.Zero, inst, IntPtr.Zero);
            if (host == IntPtr.Zero || mag == IntPtr.Zero) { output.Add("err loupe fenetre " + Marshal.GetLastWin32Error()); return; }
            SetWindowDisplayAffinity(host, 0x11); // exclue des captures d'écran
            Apply();
            ready = true;
            MSG msg;
            while (true)
            {
                if (!shown)
                {
                    if (GetMessage(out msg, IntPtr.Zero, 0, 0) <= 0) return;
                    if (!Handle(ref msg)) return;
                    continue;
                }
                while (PeekMessage(out msg, IntPtr.Zero, 0, 0, 1))
                    if (!Handle(ref msg)) return;
                if (!shown) continue;
                Update();
                DwmFlush(); // une image par rafraîchissement de l'écran
            }
        }
        catch (Exception e)
        {
            output.Add("err loupe " + e.Message.Replace('\n', ' '));
        }
    }

    static bool Handle(ref MSG m)
    {
        if (m.message == WM_QUIT) return false;
        if (m.message == WM_SHOW)
        {
            if (m.wParam != IntPtr.Zero)
            {
                Update();
                int s; lock (gate) s = size;
                SetWindowPos(host, HWND_TOPMOST, GetSystemMetrics(0) / 2 - s / 2, GetSystemMetrics(1) / 2 - s / 2, s, s, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            }
            else ShowWindow(host, 0);
            return true;
        }
        if (m.message == WM_CFG) { Apply(); return true; }
        TranslateMessage(ref m);
        DispatchMessage(ref m);
        return true;
    }

    static void Apply()
    {
        int s; float f; bool r;
        lock (gate) { s = size; f = factor; r = round; }
        SetWindowPos(host, IntPtr.Zero, GetSystemMetrics(0) / 2 - s / 2, GetSystemMetrics(1) / 2 - s / 2, s, s, SWP_NOACTIVATE | SWP_NOZORDER);
        SetWindowPos(mag, IntPtr.Zero, 0, 0, s, s, SWP_NOACTIVATE | SWP_NOZORDER);
        SetWindowRgn(host, r ? CreateEllipticRgn(0, 0, s + 1, s + 1) : CreateRoundRectRgn(0, 0, s + 1, s + 1, s / 16, s / 16), true);
        var t = new MAGTRANSFORM { v = new float[] { f, 0, 0, 0, f, 0, 0, 0, 1 } };
        MagSetWindowTransform(mag, ref t);
        // La loupe, son contour et le réticule ne sont pas grossis.
        IntPtr[] ex; lock (gate) ex = extra;
        var list = new IntPtr[ex.Length + 1];
        list[0] = host;
        Array.Copy(ex, 0, list, 1, ex.Length);
        MagSetWindowFilterList(mag, 0, list.Length, list);
    }

    static void Update()
    {
        int s; float f;
        lock (gate) { s = size; f = factor; }
        int part = (int)Math.Round(s / f);
        int x = GetSystemMetrics(0) / 2 - part / 2, y = GetSystemMetrics(1) / 2 - part / 2;
        MagSetWindowSource(mag, new RECT { left = x, top = y, right = x + part, bottom = y + part });
        InvalidateRect(mag, IntPtr.Zero, true);
    }
}
