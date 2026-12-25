import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title:"Twiggy Genie · Food workspace",
  description:"A safe, conversational food ordering workspace powered by Twiggy Commerce and MCP.",
};
export default function RootLayout({ children }:Readonly<{ children:React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
