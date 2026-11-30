import React from 'react';

/** Marca d'água da marca atual (Huginn ou Muninn), em uma cor, para as áreas sem informação. */
export const Watermark: React.FC<{ className?: string }> = ({ className = 'h-40' }) => (
  <div aria-hidden className={`marca-dagua mx-auto w-full ${className}`} />
);
