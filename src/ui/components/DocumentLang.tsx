// Keeps <html lang> in step with the game language, so screen readers and hyphenation follow it (SPEC §6.8, §11).
import { useEffect } from 'react';
import { useLang } from '../hooks/useText.ts';

export function DocumentLang() {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return null;
}
