/// <reference types="@types/chrome" />

interface Settings {
  ticketQuantity: string;
  autoCheckTerms: boolean;
  autoSolveCaptcha: boolean;
}

type Message = { what: 'ocr'; dataUri: string } | { what: 'solveCaptcha'; dataUris: string[] } | { what: 'setStatus'; start: boolean } | { what: 'getStatus' };
