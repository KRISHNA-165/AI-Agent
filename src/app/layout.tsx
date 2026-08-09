import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'AI Agent Workflow Builder — Mini n8n',
  description: 'Enterprise AI Agent Workflow Builder with 2-Layer Security & Real-Time GraphQL Subscriptions',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <div className="min-h-screen flex flex-col bg-[#0B0F19]">
          {children}
        </div>
      </body>
    </html>
  );
}
