
"use client";

import {
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";

import { getDocuments } from "@/lib/documents/api";
import type { Document } from "@/types/document";

export function useDocuments() {
  const [documents, setDocuments] =
    useState<Document[]>([]);

  const [isLoading, setIsLoading] =
    useState(true);

  const [error, setError] = useState("");

  const controllerRef =
    useRef<AbortController | null>(null);

  const fetchDocuments = useCallback(() => {
    controllerRef.current?.abort();

    const controller = new AbortController();

    controllerRef.current = controller;

    return getDocuments(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setDocuments(data);
          setError("");
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;

        setError(
          error instanceof Error
            ? error.message
            : "Unable to load documents."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });
  }, []);

  const refreshDocuments = useCallback(() => {
    setIsLoading(true);
    setError("");

    return fetchDocuments();
  }, [fetchDocuments]);

  useEffect(() => {
    void fetchDocuments();

    return () => {
      controllerRef.current?.abort();
    };
  }, [fetchDocuments]);

  return {
    documents,
    isLoading,
    error,
    refreshDocuments,
  };
}
