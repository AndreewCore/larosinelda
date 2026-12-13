"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";

/*
 * Folded or unfolded staff sidebar (D-042). The truth lives in two attributes
 * on <html>, read by the `sidebar-collapsed` variant in globals.css, so the
 * width is right from the first paint and no component state has to agree
 * with it:
 * - data-staff-sidebar="collapsed": the desktop choice, kept in localStorage;
 * - data-staff-sidebar-tablet="expanded": unfolded on a landscape tablet, for
 *   this visit only (the tablet starts folded to leave room to the till).
 * Below 1024 px there is no sidebar: the drawer takes its place.
 */

export const SIDEBAR_STORAGE_KEY = "staff-sidebar";
const DESKTOP_QUERY = "(width >= 80rem)";
const TABLET_QUERY = "(width >= 64rem) and (width < 80rem)";
const DESKTOP_ATTR = "data-staff-sidebar";
const TABLET_ATTR = "data-staff-sidebar-tablet";

/**
 * Runs inline before the sidebar is parsed on a full page load, so a folded
 * desktop sidebar never flashes unfolded. Kept tiny and self-contained: it is
 * serialised into the HTML.
 */
export const SIDEBAR_BOOT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(SIDEBAR_STORAGE_KEY)})==="collapsed")document.documentElement.setAttribute(${JSON.stringify(DESKTOP_ATTR)},"collapsed")}catch(e){}`;

/** Whether the sidebar is folded to icons right now; false where there is no sidebar (phones). */
function readCollapsed(): boolean {
  const html = document.documentElement;
  if (window.matchMedia(DESKTOP_QUERY).matches) return html.getAttribute(DESKTOP_ATTR) === "collapsed";
  if (window.matchMedia(TABLET_QUERY).matches) return html.getAttribute(TABLET_ATTR) !== "expanded";
  return false;
}

/** Notifies on a width change across a breakpoint and on any change of the two attributes. */
function subscribe(onChange: () => void): () => void {
  const queries = [window.matchMedia(DESKTOP_QUERY), window.matchMedia(TABLET_QUERY)];
  queries.forEach((q) => q.addEventListener("change", onChange));
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: [DESKTOP_ATTR, TABLET_ATTR] });
  return () => {
    queries.forEach((q) => q.removeEventListener("change", onChange));
    observer.disconnect();
  };
}

/**
 * The folded state for components that need it in JS (tooltips, the toggle's
 * aria-expanded). Null while hydrating: the server cannot know the width.
 */
export function useSidebarCollapsed(): boolean | null {
  return useSyncExternalStore<boolean | null>(subscribe, readCollapsed, () => null);
}

/** Folds or unfolds the sidebar; on a desktop the choice is remembered. */
export function toggleSidebar() {
  const html = document.documentElement;
  const collapsed = readCollapsed();
  if (window.matchMedia(DESKTOP_QUERY).matches) {
    if (collapsed) html.removeAttribute(DESKTOP_ATTR);
    else html.setAttribute(DESKTOP_ATTR, "collapsed");
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "expanded" : "collapsed");
    } catch {
      // Private mode or storage disabled: the choice holds for this visit only.
    }
  } else if (collapsed) {
    html.setAttribute(TABLET_ATTR, "expanded");
  } else {
    html.removeAttribute(TABLET_ATTR);
  }
}

/**
 * Applies the remembered desktop choice before paint when the staff area is
 * entered by client navigation (from /login), where the inline boot script
 * of a full load does not run.
 */
export function useRestoreSidebar() {
  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_STORAGE_KEY) === "collapsed") {
        document.documentElement.setAttribute(DESKTOP_ATTR, "collapsed");
      }
    } catch {
      // Storage unavailable: keep the default width.
    }
  }, []);
}
