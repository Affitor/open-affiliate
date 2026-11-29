import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Content Lab: AI Affiliate Content Generator",
  description:
    "Content Lab is an AI affiliate content generator: pick programs and it drafts a blog review, LinkedIn post, X thread or Reddit post from their terms.",
};

export default function ContentLabLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="dark bg-[#0a0a0a] text-white min-h-screen">
      {/* Server-rendered heading and intro; the tool below is a client component. */}
      <header className="max-w-5xl mx-auto px-6 pt-8">
        <h1 className="text-title font-semibold tracking-tight">Content Lab: write affiliate content with AI</h1>
        <p className="text-white/60 text-sm mt-2 max-w-3xl">
          Pick up to five affiliate programs from the registry, choose a platform and a format, and Content Lab drafts your
          affiliate marketing content from their listed terms: a blog review, LinkedIn post, X thread or Reddit post. Edit
          it, then publish with your own links.
        </p>
      </header>
      {children}
    </div>
  );
}
