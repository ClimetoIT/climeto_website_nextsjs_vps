import Script from "next/script";
import "../src/index.css";
import Navbar from "../src/Navbar";
import Footer from "../src/footer/footer";
import ScrollToTop from "../src/ScrollToTop";
import VisitTracker from "../src/VisitTracker";

export const metadata = {
  metadataBase: new URL("https://climeto.com"),
  title: {
    default: "Climeto Sustainable Services",
    template: "%s | Climeto",
  },
  description: "Climeto Sustainable Services",
};

export default function RootLayout({ children }) {
  const leadTrackerUrl = (process.env.NEXT_PUBLIC_LEADTRACKER_URL || "").replace(/\/+$/, "");

  return (
    <html lang="en">
      <body>
        <VisitTracker />
        <Navbar />
        <ScrollToTop />
        {children}
        <Footer />
        {leadTrackerUrl ? (
          <Script
            src={`${leadTrackerUrl}/track.js`}
            data-api={`${leadTrackerUrl}/api/track`}
            strategy="afterInteractive"
          />
        ) : null}
      </body>
    </html>
  );
}



