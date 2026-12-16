'use client';

import React from 'react';

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  return (
    <div className="flex-1 flex flex-col bg-[#F7F4ED] text-[#171A2C] min-h-screen">
      {children}
    </div>
  );
};
