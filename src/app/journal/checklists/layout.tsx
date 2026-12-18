import "../playbooks/playbooks.css";
import "./checklists.css";
export default function ChecklistLayout({ children }: { children: React.ReactNode }) {
  return <div className="pb-ui check-ui">{children}</div>;
}
