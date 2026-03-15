import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DappleDoc Pharmacy Directory",
  description: "Internal pharmacy directory and lookup tool for DappleDoc",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-dappledoc-background">
        <header className="bg-white shadow-sm border-b border-gray-200">
          <div className="max-w-7xl mx-auto px-4 py-4 sm:px-6 lg:px-8">
            <div className="flex items-center">
              <span className="logo-icon"></span>
              <div>
                <h1 className="logo-text">dappledoc</h1>
                <p className="text-gray-600 text-sm">Pharmacy Directory</p>
              </div>
            </div>
          </div>
        </header>
        <main className="max-w-7xl mx-auto px-4 py-8 sm:px-6 lg:px-8">
          {children}
        </main>
      </body>
    </html>
  );
}