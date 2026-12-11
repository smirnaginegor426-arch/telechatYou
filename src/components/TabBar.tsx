import { NavLink, useLocation } from "react-router";
import { motion } from "framer-motion";
import { House, Search, UserRound } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { trpc } from "@/providers/trpc";

export function TabBar({ unreadTotal = 0 }: { unreadTotal?: number }) {
  const location = useLocation();
  const me = trpc.profile.me.useQuery(undefined, { staleTime: 60_000 });
  const profile = me.data?.profile;
  const hidden =
    location.pathname.startsWith("/chat/") ||
    location.pathname.startsWith("/new") ||
    location.pathname.startsWith("/settings") ||
    location.pathname.startsWith("/user/");
  if (hidden) return null;

  const tabs = [
    { to: "/", label: "Главная", icon: House },
    { to: "/search", label: "Поиск", icon: Search },
    { to: "/profile", label: "Профиль", icon: UserRound },
  ];

  return (
    <nav className="absolute bottom-0 left-0 right-0 z-30 safe-bottom" aria-label="Основная навигация">
      <div className="tcy-pinterest-nav-bg" />
      <div className="relative mx-auto flex w-fit items-center justify-center gap-3 px-5 pt-4 pb-3">
        {tabs.map(({ to, label, icon: Icon }) => {
          const active = to === "/"
            ? location.pathname === "/"
            : location.pathname.startsWith(to);
          return (
            <NavLink
              key={to}
              to={to}
              aria-label={label}
              title={label}
              className="relative flex h-[68px] w-[68px] items-center justify-center rounded-[23px] border tcy-line tcy-press"
              style={{
                background: "var(--tcy-solid)",
                color: active ? "var(--tcy-text)" : "var(--tcy-dim)",
                boxShadow: active ? "0 8px 26px rgba(0,0,0,.13)" : "0 4px 16px rgba(0,0,0,.07)",
              }}
            >
              {to === "/profile" && profile ? (
                <Avatar name={profile.displayName} avatarKey={profile.avatarKey} size={38} />
              ) : (
                <Icon size={28} strokeWidth={active ? 2.5 : 1.8} fill={to === "/" && active ? "currentColor" : "none"} />
              )}
              {to === "/" && unreadTotal > 0 && (
                <motion.span
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  className="absolute -right-1 -top-1 flex h-[19px] min-w-[19px] items-center justify-center rounded-full px-1 text-[10px] font-bold"
                  style={{ background: "var(--tcy-accent)", color: "var(--tcy-on-accent)" }}
                >
                  {unreadTotal > 99 ? "99+" : unreadTotal}
                </motion.span>
              )}
              {active && <span className="pointer-events-none absolute inset-0 rounded-[23px] ring-2 ring-[color:var(--tcy-accent)]/20" />}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
