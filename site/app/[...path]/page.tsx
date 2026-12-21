import { readFile } from "node:fs/promises";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { Brand } from "../ui";
const routes = [
  "docs/setup",
  "docs/agents",
  "docs/policies",
  "privacy",
  "terms",
  "marketplace-listing",
  "support",
];
export const dynamicParams = false;
export function generateStaticParams() {
  return routes.map((route) => ({ path: route.split("/") }));
}
export default async function Page({ params }: { params: Promise<{ path: string[] }> }) {
  const route = (await params).path.join("/");
  const copy =
    route === "support"
      ? "# Wardqueue support\n\nStart with the [setup guide](/docs/setup) or check your [agent configuration](/docs/agents). For help with a request, include its ID and the error message. Leave out credentials and private issue content.\n\n[Contact support](mailto:martinsngene9@gmail.com)"
      : await readFile("content/" + route + ".md", "utf8");
  return (
    <main className="app docs">
      <nav className="between">
        <Brand />
        {routes
          .filter((x) => x !== "marketplace-listing")
          .map((x) => (
            <a href={"/" + x} key={x}>
              {x.split("/").pop()}
            </a>
          ))}
      </nav>
      <article>
        <Markdown remarkPlugins={[gfm]}>{copy}</Markdown>
      </article>
    </main>
  );
}
