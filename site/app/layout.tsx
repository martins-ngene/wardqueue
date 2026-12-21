import "@fontsource-variable/dm-sans/index.css";
import "@fontsource-variable/space-grotesk/index.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./globals.css";
import "./landing.css";
export const metadata = {
  title: "Wardqueue · Agent approval gate",
  description: "Human approval for coding agents in Jira and Bitbucket.",
  icons: { icon: "/art/Mark.svg" },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
