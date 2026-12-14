import { useEffect } from 'react';

// Phase 34: the privacy policy is a plain HTML file (frontend/public/privacy-policy.html)
// so it reads without JavaScript — Meta's app check links to it directly. This route
// keeps the old /privacy-policy link (footer, bookmarks) working by loading that file.
export const PRIVACY_POLICY_URL = '/privacy-policy.html';

export default function PrivacyPolicy() {
  useEffect(() => {
    window.location.replace(PRIVACY_POLICY_URL);
  }, []);
  return (
    <p className="p-6 text-sm text-muted-foreground">
      Opening the <a href={PRIVACY_POLICY_URL} className="underline">privacy policy</a>…
    </p>
  );
}
