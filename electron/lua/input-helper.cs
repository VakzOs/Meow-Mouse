// Assistant d'entrées Windows pour les scripts Lua de Pulsar-Vak.
// Compilé à la volée par PowerShell (Add-Type), aucun outil à installer.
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
    static volatile int blockMask; // 2=R 4=M 8=X1 16=X2 (le clic gauche n'est jamais bloqué)
    static readonly BlockingCollection<string> output = new BlockingCollection<string>();

    const int WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_RBUTTONDOWN = 0x204, WM_RBUTTONUP = 0x205;
    const int WM_MBUTTONDOWN = 0x207, WM_MBUTTONUP = 0x208, WM_XBUTTONDOWN = 0x20B, WM_XBUTTONUP = 0x20C;

    static int Bit(string b)
    {
        switch (b) { case "R": return 2; case "M": return 4; case "X1": return 8; case "X2": return 16; default: return 0; }
    }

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
                        output.Add((down ? "D " : "U ") + b);
                        if ((blockMask & Bit(b)) != 0) return (IntPtr)1;
                    }
                }
            }
        }
        return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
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
                break;
            }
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
            if (SetWindowsHookEx(14, hookProc, GetModuleHandle(null), 0) == IntPtr.Zero)
            {
                output.Add("err hook " + Marshal.GetLastWin32Error());
                return;
            }
            output.Add("ready");
            MSG m;
            while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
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
