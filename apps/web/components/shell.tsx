"use client";

import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bookmark,
  Compass,
  Ellipsis,
  History,
  Moon,
  Radar,
  Search,
  Settings2,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { updateReader, useReader } from "@/lib/reader";

const nav = [
  { href: "/", label: "Today", icon: Sun },
  { href: "/explore", label: "Explore", icon: Compass },
  { href: "/radar", label: "AI Radar", icon: Radar },
  { href: "/ask", label: "Ask NXT", icon: Sparkles },
  { href: "/catch-up", label: "Catch Me Up", icon: History },
  { href: "/library", label: "Library", icon: Bookmark },
  { href: "/settings", label: "Settings", icon: Settings2 },
] as const;

function Brand() {
  return (
    <Link href="/" aria-label="NXT. home" className="brand">
      NXT<span>.</span>
    </Link>
  );
}

function NavLink({ item, path }: { item: (typeof nav)[number]; path: string }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className="nav-link"
      aria-current={path === item.href ? "page" : undefined}
    >
      <Icon size={19} strokeWidth={1.7} aria-hidden="true" /> <span>{item.label}</span>
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const search = useRef<HTMLDialogElement>(null);
  const more = useRef<HTMLDialogElement>(null);
  const reader = useReader();

  useEffect(() => {
    if (reader.theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = reader.theme;
  }, [reader.theme]);

  useEffect(() => {
    function openSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        search.current?.showModal();
      }
    }
    window.addEventListener("keydown", openSearch);
    return () => window.removeEventListener("keydown", openSearch);
  }, []);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get("query") ?? "").trim();
    search.current?.close();
    router.push(query ? `/explore?q=${encodeURIComponent(query)}` : "/explore");
  }

  function switchTheme() {
    const dark =
      document.documentElement.dataset.theme === "dark" ||
      (reader.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    updateReader({ theme: dark ? "light" : "dark" });
  }

  const route = nav.find((item) => item.href === path)?.label ?? "Story";
  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="brand-block">
          <Brand />
          <span>Know what&apos;s next.</span>
        </div>
        <nav className="desktop-nav" aria-label="Main navigation">
          {nav.slice(0, 6).map((item) => (
            <NavLink item={item} path={path} key={item.href} />
          ))}
        </nav>
        <div className="sidebar-footer">
          <NavLink item={nav[6]} path={path} />
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="mobile-brand">
              <Brand />
            </div>
            <div className="breadcrumb">
              <span>NXT.</span>
              <span aria-hidden="true">/</span>
              <span>{route}</span>
            </div>
            <div className="top-actions">
              <button
                type="button"
                className="search-trigger"
                aria-label="Search stories"
                onClick={() => search.current?.showModal()}
              >
                <Search size={17} aria-hidden="true" />
                <span>Search stories</span>
                <kbd>Ctrl K</kbd>
              </button>
              <button
                type="button"
                className="icon-button theme-button"
                aria-label="Toggle color theme"
                onClick={switchTheme}
              >
                <Moon className="light-icon" size={18} aria-hidden="true" />
                <Sun className="dark-icon" size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>
        <main id="main-content" className="page" tabIndex={-1}>
          {children}
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {nav.slice(0, 4).map((item) => (
          <NavLink item={item} path={path} key={item.href} />
        ))}
        <button
          type="button"
          className="nav-link"
          onClick={() => more.current?.showModal()}
          aria-haspopup="dialog"
          data-active={nav.slice(4).some((item) => item.href === path)}
        >
          <Ellipsis size={21} aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>
      <dialog ref={search} className="modal" aria-labelledby="search-title">
        <div className="modal-heading">
          <h2 id="search-title">Search stories</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close search"
            onClick={() => search.current?.close()}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <form className="search-form" onSubmit={submitSearch}>
          <label className="sr-only" htmlFor="global-query">
            Search by topic or title
          </label>
          <input
            id="global-query"
            type="search"
            name="query"
            placeholder="Try ‘on-device AI’"
            maxLength={120}
          />
          <button className="button primary" type="submit">
            Search
          </button>
        </form>
      </dialog>
      <dialog ref={more} className="modal mobile-menu" aria-labelledby="more-title">
        <div className="modal-heading">
          <h2 id="more-title">More from NXT.</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close navigation"
            onClick={() => more.current?.close()}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="More pages" onClick={() => more.current?.close()}>
          {nav.slice(4).map((item) => (
            <NavLink item={item} path={path} key={item.href} />
          ))}
        </nav>
      </dialog>
    </>
  );
}
