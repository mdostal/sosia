// A side's tone rules, one rule per line as the owner typed them (PANT-4077).
export function ToneRules({ tone }: { tone: string }) {
  const rules = tone
    .split("\n")
    .map((rule) => rule.trim())
    .filter(Boolean);
  if (rules.length === 0) return <span className="soft">No tone rules yet</span>;
  return (
    <span className="soft tone">
      {rules.map((rule, i) => (
        <span key={i}>{rule}</span>
      ))}
    </span>
  );
}
