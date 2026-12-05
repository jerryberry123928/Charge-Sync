import { useId } from 'react';

interface HeroArtProps {
  /** Big figure shown on the kiosk display, e.g. "90%". */
  display: string;
  /** Small caption under the figure, e.g. "chargers free". */
  caption: string;
  /** Wordmark printed on the kiosk body. */
  brand?: string;
}

/**
 * Original illustration: a fastback EV plugged into a ChargeSync kiosk.
 * The kiosk screen is live — the landing page feeds it network availability.
 */
export function HeroArt({ display, caption, brand = 'ChargeSync' }: HeroArtProps) {
  const uid = useId().replace(/:/g, '');
  const id = (n: string) => `${uid}-${n}`;

  return (
    <svg className="hero-art" viewBox="0 0 900 540" role="img" aria-label={`Electric car plugged into a ChargeSync charger showing ${display} ${caption}`}>
      <defs>
        <linearGradient id={id('body')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#eef0f6" />
          <stop offset="1" stopColor="#b9bdcc" />
        </linearGradient>
        <linearGradient id={id('glass')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3a3e52" />
          <stop offset="0.6" stopColor="#1b1d29" />
          <stop offset="1" stopColor="#4a5070" />
        </linearGradient>
        <radialGradient id={id('rim')} cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#f4f5f9" />
          <stop offset="1" stopColor="#8d92a5" />
        </radialGradient>
        <linearGradient id={id('shell')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#eceef6" />
          <stop offset="1" stopColor="#c9cde0" />
        </linearGradient>
        <linearGradient id={id('glow')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7fa2ff" />
          <stop offset="0.5" stopColor="#4c7cf0" />
          <stop offset="1" stopColor="#a9c0ff" />
        </linearGradient>
        <linearGradient id={id('screen')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9eefc" />
          <stop offset="1" stopColor="#c7d3f6" />
        </linearGradient>
        <radialGradient id={id('shadow')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#1b1e33" stopOpacity="0.35" />
          <stop offset="1" stopColor="#1b1e33" stopOpacity="0" />
        </radialGradient>
        <filter id={id('soft')} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
      </defs>

      {/* Orbit rings behind the kiosk */}
      <g className="hero-art__orbit" fill="none" stroke="#ffffff" strokeOpacity="0.75">
        <circle cx="500" cy="300" r="232" strokeWidth="1.5" />
        <circle cx="500" cy="300" r="232" strokeWidth="1.5" strokeDasharray="2 10" strokeOpacity="0.9" transform="rotate(20 500 300)" />
      </g>
      <circle cx="292" cy="190" r="5" fill="#ffffff" />
      <circle cx="712" cy="220" r="5" fill="#ffffff" />
      <circle cx="560" cy="72" r="4" fill="#ffffff" />

      {/* Ground shadows */}
      <ellipse cx="440" cy="478" rx="390" ry="26" fill={`url(#${id('shadow')})`} />

      {/* ---------- Car ---------- */}
      <g className="hero-art__car">
        <path
          d="M90 420 C80 405 78 385 88 370 C100 352 130 340 200 330 L330 312 C380 270 420 245 470 238 C540 232 600 240 640 260 C690 285 730 305 765 318 C785 322 795 335 792 355 C790 380 785 405 770 418 L712 420 A74 74 0 0 0 568 420 L302 420 A74 74 0 0 0 158 420 Z"
          fill={`url(#${id('body')})`}
          stroke="#a8adbf"
          strokeWidth="1.2"
        />
        {/* shoulder highlight */}
        <path d="M120 362 C220 340 420 322 760 330" fill="none" stroke="#ffffff" strokeWidth="3" strokeOpacity="0.9" />
        {/* lower sill shade */}
        <path d="M300 402 L572 402" stroke="#9aa0b4" strokeWidth="2" strokeLinecap="round" />
        {/* greenhouse */}
        <path
          d="M345 312 C390 275 425 256 470 250 C535 245 590 252 625 268 C650 280 670 295 688 309 Z"
          fill={`url(#${id('glass')})`}
        />
        <path d="M522 249 L516 311" stroke="#d9dce7" strokeWidth="5" />
        <path d="M400 290 C430 270 455 262 480 260" fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="6" strokeLinecap="round" />
        {/* doors & handles */}
        <path d="M352 316 L344 402 M520 314 L522 402" stroke="#b3b8c9" strokeWidth="1.4" fill="none" />
        <rect x="455" y="334" width="34" height="5" rx="2.5" fill="#b3b8c9" />
        <rect x="610" y="334" width="34" height="5" rx="2.5" fill="#b3b8c9" />
        {/* mirror */}
        <path d="M345 314 C338 300 352 296 366 302 L362 318 Z" fill="#2a2d3d" />
        {/* lights */}
        <path d="M96 364 C120 354 152 347 190 343" stroke="#262938" strokeWidth="5" strokeLinecap="round" fill="none" />
        <path d="M770 326 C780 330 786 338 788 346" stroke="#d64550" strokeWidth="5" strokeLinecap="round" fill="none" />
        {/* wheels */}
        {[230, 640].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="420" r="60" fill="#1d1f2a" />
            <circle cx={cx} cy="420" r="42" fill={`url(#${id('rim')})`} />
            {[0, 72, 144, 216, 288].map((a) => (
              <rect key={a} x={cx - 4} y={382} width="8" height="36" rx="4" fill="#6c7187" transform={`rotate(${a} ${cx} 420)`} />
            ))}
            <circle cx={cx} cy="420" r="9" fill="#3a3e50" />
          </g>
        ))}
        {/* charge port on rear quarter */}
        <rect x="728" y="338" width="16" height="12" rx="3" fill="#4c7cf0" className="hero-art__port" />
      </g>

      {/* ---------- Cable from kiosk to car ---------- */}
      <path
        d="M556 300 C600 300 600 430 650 440 C700 450 720 400 736 352"
        fill="none"
        stroke="#23263a"
        strokeWidth="7"
        strokeLinecap="round"
      />

      {/* ---------- Kiosk ---------- */}
      <g className="hero-art__kiosk">
        <ellipse cx="500" cy="486" rx="92" ry="16" fill="#e6e8f0" stroke="#c4c8d8" />
        <ellipse cx="500" cy="478" rx="84" ry="12" fill="#f6f7fb" />
        {/* glow halo */}
        <rect x="470" y="90" width="110" height="370" rx="40" fill="#4c7cf0" opacity="0.35" filter={`url(#${id('soft')})`} className="hero-art__halo" />
        {/* shell */}
        <rect x="426" y="62" width="160" height="414" rx="34" fill={`url(#${id('shell')})`} stroke="#c7cbdc" />
        {/* blue recess */}
        <rect x="508" y="88" width="62" height="368" rx="26" fill={`url(#${id('glow')})`} />
        <rect x="518" y="100" width="42" height="344" rx="20" fill="#dfe7ff" opacity="0.55" />
        {/* holster + handle */}
        <rect x="530" y="250" width="26" height="70" rx="10" fill="#202336" />
        <path d="M538 318 L538 336 C538 346 548 346 548 336 L548 318 Z" fill="#202336" />
        {/* screen */}
        <rect x="440" y="82" width="62" height="96" rx="12" fill={`url(#${id('screen')})`} stroke="#b7c3ea" />
        <text x="471" y="128" textAnchor="middle" className="hero-art__display">
          {display}
        </text>
        <text x="471" y="146" textAnchor="middle" className="hero-art__caption">
          {caption}
        </text>
        {/* card reader + panel */}
        <rect x="444" y="196" width="52" height="40" rx="8" fill="#f1f3f9" stroke="#cfd3e2" />
        <rect x="452" y="206" width="36" height="4" rx="2" fill="#c3c8d9" />
        <rect x="452" y="216" width="24" height="4" rx="2" fill="#c3c8d9" />
        <circle cx="470" cy="300" r="10" fill="#eef0f6" stroke="#c3c8d9" />
        <text x="468" y="420" textAnchor="middle" className="hero-art__wordmark">
          {brand}
        </text>
      </g>
    </svg>
  );
}
