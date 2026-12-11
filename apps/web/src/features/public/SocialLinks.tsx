import { ExternalLink } from 'lucide-react';
import type { SVGProps } from 'react';
import { publicShopConfig } from '../../../../../shop.config';

const iconProps: SVGProps<SVGSVGElement> = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
};

function InstagramIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

function FacebookIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} {...props}>
      <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
    </svg>
  );
}

const icons = {
  instagram: InstagramIcon,
  facebook: FacebookIcon,
} as const;

export function SocialLinks() {
  const { name, socialLinks } = publicShopConfig.branding;
  if (!socialLinks.length) return null;
  return (
    <span
      className="social-links"
      role="group"
      aria-label={`Retrouvez ${name} sur les réseaux sociaux`}
    >
      {socialLinks.map((link) => {
        const Icon = link.icon ? icons[link.icon] : ExternalLink;
        return (
          <a
            key={link.url}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${link.label} ${name} (nouvel onglet)`}
          >
            <Icon aria-hidden="true" />
            <span>{link.label}</span>
          </a>
        );
      })}
    </span>
  );
}
