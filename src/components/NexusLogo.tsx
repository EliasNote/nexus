import type { SVGProps } from "react";

type NexusLogoProps = SVGProps<SVGSVGElement> & {
  strokeWidth?: number;
};

export function NexusLogo({
  strokeWidth = 20,
  ...props
}: NexusLogoProps) {
  return (
    <svg
      viewBox="0 0 510 354"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      <g stroke="currentColor" strokeWidth={strokeWidth}>
        <circle cx="66" cy="66" r="50" />
        <circle cx="98" cy="276" r="62" />
        <circle cx="293" cy="109.5" r="75" />
        <circle cx="455" cy="216.5" r="38" />
        <line x1="115.1065" y1="75.4103" x2="219.3403" y2="95.3846" />
        <line x1="145.1506" y1="235.7406" x2="235.9629" y2="158.2009" />
        <line x1="355.5815" y1="150.8348" x2="423.292" y2="195.5571" />
      </g>
    </svg>
  );
}
