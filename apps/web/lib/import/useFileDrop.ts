"use client";
/**
 * Drop a file anywhere on the screen. Pass null while files can't be taken: a stray drop is then ignored,
 * rather than letting the browser open the file and throw away what the student was doing.
 */
import { useEffect, useRef, useState } from "react";

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");

export function useFileDrop(onFiles: ((files: File[]) => void) | null): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(onFiles);
  useEffect(() => {
    latest.current = onFiles;
  });

  useEffect(() => {
    const move = (e: DragEvent) => {
      if (!hasFiles(e)) return; // dragging text into a field still works
      e.preventDefault();
      e.dataTransfer!.dropEffect = latest.current ? "copy" : "none";
      setOver(!!latest.current);
    };
    // No relatedTarget: the pointer left the window, not just one element for the next.
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false);
    };
    const drop = (e: DragEvent) => {
      setOver(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      const files = [...e.dataTransfer!.files];
      if (files.length) latest.current?.(files);
    };
    addEventListener("dragenter", move);
    addEventListener("dragover", move);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", move);
      removeEventListener("dragover", move);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  }, []);

  return over && onFiles !== null;
}
