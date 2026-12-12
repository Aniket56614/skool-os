import { useId } from "react";

export type WorkflowKind = "attendance" | "finance" | "insights" | "transport" | "family";

const TITLES: Record<WorkflowKind, string> = {
  attendance: "An illustrated class register, with a checked attendance sheet",
  finance: "An illustrated receipt and rupee coin, connecting a payment to its record",
  insights: "Attendance, fees and follow-ups brought into a single illustrated focus",
  transport: "An illustrated school bus connecting school, its route and home",
  family: "Illustrated school notices and homework arriving together for a family",
};

/** Brand illustrations of real workflows; deliberately not represented as app screenshots. */
export function WorkflowArt({ kind }: { kind: WorkflowKind }) {
  const titleId = useId();
  return (
    <div className={`workflow-art workflow-art-${kind}`}>
      <svg viewBox="0 0 600 420" role="img" aria-labelledby={titleId}>
        <title id={titleId}>{TITLES[kind]}</title>
        <circle cx="300" cy="210" r="148" className="wa-orbit" />
        <circle cx="300" cy="210" r="181" className="wa-orbit wa-orbit-dashed" />
        {kind === "attendance" && <g>
          <g transform="rotate(-12 300 210)"><rect x="180" y="67" width="234" height="290" rx="12" fill="#d5c9b2" /><rect x="173" y="55" width="234" height="290" rx="12" fill="#eee3cf" /></g>
          <g className="wa-paper" transform="rotate(5 300 210)">
            <rect x="199" y="70" width="234" height="290" rx="12" fill="#fffdf7" />
            <rect x="220" y="94" width="38" height="5" rx="2" fill="#e87559" />
            <text x="220" y="135" className="wa-title">Class register</text>
            {[172, 211, 250, 289].map((y, i)=><g key={y}><path d={`M220 ${y+20}h190`} stroke="#e3dfd4" /><circle cx="233" cy={y} r="9" fill={i===2 ? "#f1b39e" : "#dce2cd"} /><path d={`m229 ${y} 3 3 5-6`} stroke="#536047" fill="none" strokeWidth="2" /><rect x="254" y={y-4} width={i%2 ? 100 : 125} height="7" rx="3" fill="#ddd9cd" /></g>)}
          </g>
          <circle cx="171" cy="281" r="49" fill="#df7054" /><path d="m149 281 15 15 29-34" stroke="#fff8e9" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M459 106v26m-13-13h26" stroke="#888e74" strokeWidth="2" />
        </g>}
        {kind === "finance" && <g>
          <g transform="rotate(-8 300 210)" className="wa-paper">
            <path d="M198 61h207v300l-17-10-17 10-17-10-17 10-17-10-17 10-17-10-17 10-17-10-17 10-17-10-20 10z" fill="#fffdf7" />
            <text x="224" y="108" className="wa-note">SCHOOL FEES</text><text x="224" y="144" className="wa-title">All accounted for.</text>
            <path d="M224 165h155" stroke="#e1dbce" strokeDasharray="4 5" />
            {[194, 221, 248].map((y,i)=><g key={y}><rect x="224" y={y} width={84-i*13} height="7" rx="3" fill="#ddd9cd" /><rect x="348" y={y} width="30" height="7" rx="3" fill="#b7bba8" /></g>)}
            <path d="M224 282h155" stroke="#e1dbce" /><circle cx="238" cy="314" r="12" fill="#dce2cd" /><path d="m233 313 4 5 7-9" stroke="#657456" fill="none" strokeWidth="2" /><text x="260" y="320" className="wa-note">RECEIPT READY</text>
          </g>
          <ellipse cx="421" cy="280" rx="58" ry="62" fill="#bb5b42" /><circle cx="414" cy="273" r="58" fill="#e88461" /><circle cx="414" cy="273" r="46" stroke="#f4b394" strokeWidth="1.5" fill="none" /><text x="394" y="292" fontSize="57" fill="#fff0d7">&#8377;</text>
        </g>}
        {kind === "insights" && <g>
          <circle cx="300" cy="211" r="98" fill="#dcdccb" /><circle cx="300" cy="211" r="73" fill="#f7f3e8" /><circle cx="300" cy="211" r="47" fill="#e7795b" /><circle cx="300" cy="211" r="17" fill="#f8e5cf" />
          <path d="M300 44v35m0 264v35M133 211H98m404 0h-35" stroke="#9ca084" strokeWidth="1.5" />
          <g className="wa-paper" transform="rotate(-7 203 114)"><rect x="115" y="81" width="177" height="65" rx="10" fill="#fffdf7" /><circle cx="145" cy="113" r="12" fill="#dce2cd" /><text x="168" y="120" className="wa-label">Attendance</text></g>
          <g className="wa-paper" transform="rotate(7 420 180)"><rect x="367" y="147" width="128" height="65" rx="10" fill="#fffdf7" /><circle cx="394" cy="179" r="11" fill="#f0c0aa" /><text x="416" y="186" className="wa-label">Fees</text></g>
          <g className="wa-paper" transform="rotate(-3 298 325)"><rect x="222" y="297" width="170" height="65" rx="10" fill="#fffdf7" /><circle cx="249" cy="329" r="11" fill="#dce2cd" /><text x="270" y="336" className="wa-label">Follow-ups</text></g>
        </g>}
        {kind === "transport" && <g>
          <path d="M100 129h400M100 210h400M100 291h400M180 70v280M300 70v280M420 70v280" stroke="#dcd6c6" strokeWidth="14" />
          <path d="M151 128h147q42 0 42 42v78q0 43 43 43h71" stroke="#e27a5a" strokeWidth="5" strokeDasharray="1 11" strokeLinecap="round" fill="none" />
          <g transform="rotate(-8 300 210)" className="wa-paper"><rect x="225" y="160" width="194" height="96" rx="20" fill="#d4a260" /><rect x="218" y="148" width="194" height="96" rx="20" fill="#f2ca8c" /><path d="M242 164h143v38H242z" fill="#75816e" /><path d="M276 164v38m35-38v38m35-38v38" stroke="#f2ca8c" strokeWidth="6" /><circle cx="259" cy="246" r="16" fill="#3f493e" /><circle cx="370" cy="246" r="16" fill="#3f493e" /><path d="M236 220h37m100 0h20" stroke="#fff0ce" strokeWidth="5" strokeLinecap="round" /></g>
          <circle cx="151" cy="128" r="17" fill="#788867" /><circle cx="151" cy="128" r="6" fill="#f6f0df" /><circle cx="454" cy="291" r="17" fill="#e47c5d" /><circle cx="454" cy="291" r="6" fill="#f6f0df" />
          <text x="119" y="93" className="wa-note">SCHOOL</text><text x="428" y="339" className="wa-note">HOME</text>
        </g>}
        {kind === "family" && <g>
          <g transform="rotate(-10 300 220)" className="wa-paper"><rect x="166" y="139" width="268" height="184" rx="14" fill="#ddc9aa" /><path d="m166 148 134 101 134-101" stroke="#bdab8d" strokeWidth="2" /><path d="m166 315 95-82m173 82-95-82" stroke="#bdab8d" strokeWidth="2" /></g>
          <g transform="rotate(6 300 168)" className="wa-paper"><rect x="197" y="68" width="218" height="192" rx="12" fill="#fffdf7" /><rect x="219" y="91" width="36" height="5" rx="2" fill="#e87559" /><text x="219" y="131" className="wa-title">A little closer.</text><text x="219" y="164" className="wa-note">HOMEWORK</text><path d="M219 180h142m-142 17h114" stroke="#ded8ca" strokeWidth="7" strokeLinecap="round" /><text x="219" y="238" className="wa-note">NOTICES / RESULTS / FEES</text></g>
          <circle cx="430" cy="279" r="45" fill="#e47c5d" /><path d="M413 284h34l-5-9v-10a12 12 0 0 0-24 0v10zm13 7q4 7 8 0" stroke="#fff4df" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>}
      </svg>
      <span className="workflow-art-caption">Workflow illustration <span aria-hidden>&#8599;</span></span>
    </div>
  );
}
