"use client";

import type { ReactNode } from "react";
import { MobileNav, Sidebar, type PageId } from "./Sidebar";

// Frame for the extra pages: sidebar, background, phone navigation.
export function PageShell({
  page,
  title,
  intro,
  children,
}: {
  page: PageId;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-[#05040b] text-white [background-image:radial-gradient(ellipse_at_top_left,rgba(124,58,237,0.18),transparent_45%)]">
      <Sidebar page={page} />
      <main className="min-w-0 flex-1 px-4 pb-28 pt-6 sm:px-6 lg:pb-10">
        <h1 className="text-2xl font-bold">{title}</h1>
        {intro && <div className="mt-1 max-w-3xl text-sm text-gray-400">{intro}</div>}
        {children}
      </main>
      <MobileNav page={page} />
    </div>
  );
}
