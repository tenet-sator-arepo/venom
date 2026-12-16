using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading;

namespace Venom
{
    public static class Eyes
    {
        private const int EveryMs = 150;
        private const int RestMs = 90000;
        private const int WatchMs = 20000;
        private const int FreshMs = 700;
        private const int HoldMs = 400;
        private const int KeptLines = 6;
        private const int TitleLimit = 120;

        private static readonly object Gate = new object();
        private static readonly Stopwatch Clock = Stopwatch.StartNew();
        private static readonly Dictionary<long, string> Open = new Dictionary<long, string>();
        private static readonly Dictionary<long, string> Born = new Dictionary<long, string>();
        private static readonly List<string> Gone = new List<string>();
        private static readonly HashSet<uint> OwnProcesses = new HashSet<uint>();

        private static Thread watcher;
        private static long[] ownWindows = new long[0];
        private static long touchedAt;
        private static long printedAt = -1;
        private static long movedAt;
        private static int moves;
        private static byte[] lastPrint;
        private static bool known;
        private static bool armed;
        private static long expected;
        private static long inFront;
        private static long stranger;
        private static long strangerSince;

        public static void Touch(long[] own)
        {
            lock (Gate)
            {
                touchedAt = Clock.ElapsedMilliseconds;
                if (own != null)
                {
                    ownWindows = own;
                    foreach (long window in own)
                    {
                        uint process;
                        Native.GetWindowThreadProcessId(new IntPtr(window), out process);
                        if (process != 0)
                        {
                            OwnProcesses.Add(process);
                        }
                    }
                }
                if (watcher == null)
                {
                    Forget();
                    watcher = new Thread(Watch);
                    watcher.IsBackground = true;
                    watcher.Start();
                }
            }
        }

        public static void Acting()
        {
            lock (Gate)
            {
                armed = false;
                movedAt = Clock.ElapsedMilliseconds;
            }
        }

        public static void Arm(long window)
        {
            long front = Hands.Foreground();
            lock (Gate)
            {
                expected = window;
                inFront = front;
                stranger = 0;
                armed = true;
            }
        }

        public static int Still()
        {
            lock (Gate)
            {
                long now = Clock.ElapsedMilliseconds;
                return printedAt < 0 || now - printedAt > FreshMs ? 0 : (int)Math.Min(int.MaxValue, now - movedAt);
            }
        }

        internal static byte[] Latest(out long still)
        {
            lock (Gate)
            {
                bool fresh = printedAt >= 0 && Clock.ElapsedMilliseconds - printedAt <= FreshMs;
                still = fresh ? Math.Max(0, printedAt - movedAt) : 0;
                return fresh ? lastPrint : null;
            }
        }

        public static int Moves()
        {
            lock (Gate)
            {
                return moves;
            }
        }

        public static bool Awake()
        {
            lock (Gate)
            {
                return printedAt >= 0 && Clock.ElapsedMilliseconds - printedAt <= FreshMs;
            }
        }

        public static string[] Blinked()
        {
            lock (Gate)
            {
                string[] lines = Gone.ToArray();
                Gone.Clear();
                Born.Clear();
                return lines;
            }
        }

        private static void Forget()
        {
            Open.Clear();
            Born.Clear();
            Gone.Clear();
            lastPrint = null;
            printedAt = -1;
            movedAt = Clock.ElapsedMilliseconds;
            known = false;
            armed = false;
        }

        private static void Watch()
        {
            while (true)
            {
                long[] own;
                bool watching;
                lock (Gate)
                {
                    if (Clock.ElapsedMilliseconds - touchedAt > RestMs)
                    {
                        watcher = null;
                        Forget();
                        return;
                    }
                    own = ownWindows;
                    watching = Clock.ElapsedMilliseconds - touchedAt <= WatchMs;
                }
                try
                {
                    if (watching)
                    {
                        Feel(own);
                    }
                }
                catch (Exception)
                {
                }
                bool stirred = false;
                try
                {
                    stirred = Glance();
                }
                catch (Exception)
                {
                }
                if (stirred)
                {
                    Console.Out.WriteLine("{\"type\":\"stirred\"}");
                    Console.Out.Flush();
                }
                Thread.Sleep(EveryMs);
            }
        }

        private static void Feel(long[] own)
        {
            byte[] now = Hands.Print();
            bool moved = lastPrint != null && Hands.Differs(lastPrint, now, own);
            lock (Gate)
            {
                lastPrint = now;
                printedAt = Clock.ElapsedMilliseconds;
                if (moved)
                {
                    movedAt = printedAt;
                    moves++;
                }
            }
        }

        private static bool Glance()
        {
            Dictionary<long, string> now = new Dictionary<long, string>();
            foreach (long window in Hands.Shown())
            {
                string name = NameOf(window);
                if (name != null)
                {
                    now[window] = name;
                }
            }
            long front = Hands.Foreground();
            lock (Gate)
            {
                if (known)
                {
                    foreach (KeyValuePair<long, string> window in now)
                    {
                        if (!Open.ContainsKey(window.Key))
                        {
                            Born[window.Key] = window.Value;
                        }
                    }
                    foreach (KeyValuePair<long, string> window in Open)
                    {
                        string born;
                        if (!now.ContainsKey(window.Key) && !Hands.Exists(window.Key) && Born.TryGetValue(window.Key, out born))
                        {
                            Born.Remove(window.Key);
                            if (Gone.Count < KeptLines)
                            {
                                Gone.Add(window.Value);
                            }
                        }
                    }
                }
                Open.Clear();
                foreach (KeyValuePair<long, string> window in now)
                {
                    Open[window.Key] = window.Value;
                }
                known = true;
                return Surprised(front, now);
            }
        }

        private static bool Surprised(long front, Dictionary<long, string> now)
        {
            if (!armed || front == 0 || front == expected || front == inFront || !now.ContainsKey(front))
            {
                stranger = 0;
                return false;
            }
            long at = Clock.ElapsedMilliseconds;
            if (front != stranger)
            {
                stranger = front;
                strangerSince = at;
                return false;
            }
            if (at - strangerSince < HoldMs)
            {
                return false;
            }
            armed = false;
            return true;
        }

        private static string NameOf(long window)
        {
            uint process;
            Native.GetWindowThreadProcessId(new IntPtr(window), out process);
            lock (Gate)
            {
                if (process == 0 || OwnProcesses.Contains(process))
                {
                    return null;
                }
            }
            StringBuilder title = new StringBuilder(TitleLimit + 1);
            Native.GetWindowText(new IntPtr(window), title, title.Capacity);
            string name = title.ToString().Trim();
            return name.Length == 0 ? null : name;
        }
    }
}
