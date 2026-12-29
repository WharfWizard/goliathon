import { contactsFor } from "../../lib/support-contacts.js";

// The support card shown in the chat when someone's words suggest they may
// be in crisis. It appears straight away, whatever the AI replies, and stays
// until they close it. Contacts follow the case's legal system.
export default function SupportCard({ country, onClose }) {
  return (
    <div role="alert" aria-live="assertive" style={{ background: "#0b2f55", border: "1px solid #f5c84299", borderRadius: 10, padding: "14px 16px", margin: "6px 0 10px", color: "#e8f0f7", fontSize: 13, lineHeight: 1.65 }}>
      <div style={{ fontWeight: 700, color: "#fff", fontSize: 14, marginBottom: 4 }}>You matter more than this case.</div>
      <div style={{ marginBottom: 8 }}>If you're thinking about ending your life or harming yourself, please talk to someone now. You don't have to explain everything, and you don't have to be in immediate danger to call.</div>
      <ul style={{ margin: "0 0 8px", paddingLeft: 18 }}>
        {contactsFor(country).map((c) => (
          <li key={c.name} style={{ marginBottom: 4 }}><b style={{ color: "#fff" }}>{c.name}:</b> {c.how}</li>
        ))}
      </ul>
      <div style={{ color: "#b8cadb" }}>Your case is safe here and will still be here whenever you're ready.</div>
      {onClose && <button onClick={onClose} style={{ marginTop: 8, background: "none", border: "none", color: "#f5c842", textDecoration: "underline", cursor: "pointer", fontSize: 12, padding: 0 }}>Close this</button>}
    </div>
  );
}
