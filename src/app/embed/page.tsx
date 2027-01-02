import type { JSX } from "react"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Embed",
  description:
    "Show a program's OAS, commission or cookie window on your site: SVG badges for READMEs and partner pages, plus a public JSON API. Free, no key needed.",
}

export default function EmbedPage(): JSX.Element {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <header className="mb-10">
        <p className="text-sm font-medium uppercase tracking-wide text-blue-600">Embed</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight">
          Show your OAS anywhere.
        </h1>
        <p className="mt-3 text-lg text-neutral-600">
          SVG badges and direct API reads. Free for public use.
        </p>
      </header>

      <Section title="SVG badge" hint="Zero JavaScript. Works in GitHub READMEs, Notion, docs, anywhere Markdown goes.">
        <Live>
          <img
            src="/api/badge/honeycold"
            alt="HoneyCold OAS"
            style={{ height: 22, imageRendering: "pixelated" }}
          />
          <img
            src="/api/badge/honeycold?theme=dark"
            alt="HoneyCold OAS (dark)"
            style={{ height: 22 }}
          />
          <img src="/api/badge/honeycold?style=card" alt="HoneyCold card" style={{ height: 88 }} />
        </Live>
        <Snippet lang="md">
          {`![OAS](https://openaffiliate.dev/api/badge/honeycold)
![OAS](https://openaffiliate.dev/api/badge/honeycold?theme=dark)
![OAS](https://openaffiliate.dev/api/badge/honeycold?style=card)`}
        </Snippet>
        <Snippet lang="html">
          {`<img src="https://openaffiliate.dev/api/badge/honeycold" alt="OAS" />`}
        </Snippet>
        <Note>
          Query params: <code>variant</code> (score | commission | cookie) ·{" "}
          <code>theme</code> (light | dark | flat) · <code>style</code> (pill | card).
        </Note>
      </Section>

      <Section
        title="Direct API"
        hint="If you want full control over rendering, hit the REST API directly. CORS-enabled, no auth for public reads."
      >
        <Snippet lang="bash">
          {`curl https://openaffiliate.dev/api/programs/honeycold
curl "https://openaffiliate.dev/api/programs?category=SaaS&limit=10"`}
        </Snippet>
        <Note>
          See <a href="/docs/api" className="text-blue-600 underline">the API reference</a> for
          filters, sort options, and response schema.
        </Note>
      </Section>
    </main>
  )
}

function Section({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: React.ReactNode
}): JSX.Element {
  return (
    <section className="mb-16 border-t border-neutral-200 pt-10">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {hint ? <p className="mt-2 text-sm text-neutral-600">{hint}</p> : null}
      <div className="mt-6 space-y-4">{children}</div>
    </section>
  )
}

function Live({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <div className="rounded-lg border border-dashed border-neutral-300 bg-white p-6">
      <div className="mb-3 text-xs uppercase tracking-wide text-neutral-400">Live preview</div>
      <div className="flex flex-wrap items-start gap-3">{children}</div>
    </div>
  )
}

function Snippet({ lang, children }: { lang: string; children: string }): JSX.Element {
  return (
    <div className="rounded-lg bg-neutral-950 p-4">
      <div className="mb-2 flex items-center justify-between text-xs text-neutral-500">
        <span>{lang}</span>
      </div>
      <pre className="overflow-x-auto text-xs leading-5 text-neutral-200">
        <code>{children}</code>
      </pre>
    </div>
  )
}

function Note({ children }: { children: React.ReactNode }): JSX.Element {
  return <p className="text-xs text-neutral-500">{children}</p>
}
