import { useLocale } from '../i18n/LocaleContext.tsx';
import type { KnowledgeGraphData } from '../types/api.ts';

interface Props {
  graph: KnowledgeGraphData;
  onSelectEntityType?: (entityType: string) => void;
}

const NODE_COLORS: Record<string, { fill: string; stroke: string; text: string }> = {
  Project: { fill: '#1d4ed8', stroke: '#1e40af', text: '#ffffff' },
  Contract: { fill: '#f8fafc', stroke: '#0f766e', text: '#0f172a' },
  Document: { fill: '#f8fafc', stroke: '#2563eb', text: '#0f172a' },
  Meeting: { fill: '#f8fafc', stroke: '#4f46e5', text: '#0f172a' },
  Action: { fill: '#f8fafc', stroke: '#d97706', text: '#0f172a' },
  Risk: { fill: '#fef2f2', stroke: '#dc2626', text: '#991b1b' },
};

const NODE_TYPE_FA: Record<string, string> = {
  Project: 'پروژه',
  Contract: 'قرارداد',
  Document: 'سند',
  Meeting: 'جلسه',
  Action: 'اقدام',
  Risk: 'ریسک',
};

export function KnowledgeGraphView({ graph, onSelectEntityType }: Props) {
  const { locale } = useLocale();
  const center = graph.nodes.find((n) => n.type === 'Project');
  const satellites = graph.nodes.filter((n) => n.type !== 'Project').slice(0, 14);

  const width = 760;
  const height = 340;
  const cx = width / 2;
  const cy = height / 2;
  const rx = 275;
  const ry = 122;

  const positions = new Map<string, { x: number; y: number }>();
  if (center) {
    positions.set(center.id, { x: cx, y: cy });
  }

  satellites.forEach((node, idx) => {
    const angle = (idx / Math.max(satellites.length, 1)) * Math.PI * 2 - Math.PI / 2;
    positions.set(node.id, {
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    });
  });

  if (!center) {
    return (
      <div className="py-10 text-center text-sm text-slate-500">
        {locale === 'fa'
          ? 'هنوز موجودیت مرتبطی در گراف دانش پروژه ثبت نشده است.'
          : 'No linked project entities available yet.'}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[320px] select-none"
        role="img"
        aria-label={locale === 'fa' ? 'گراف دانش پروژه' : 'Authorized Project Knowledge Graph'}
      >
        {graph.edges.map((edge, i) => {
          const from = positions.get(edge.from);
          const to = positions.get(edge.to);
          if (!from || !to) return null;
          return (
            <line
              key={`${edge.from}-${edge.to}-${i}`}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke="#cbd5e1"
              strokeWidth="1.25"
            />
          );
        })}

        {satellites.map((node) => {
          const pos = positions.get(node.id);
          if (!pos) return null;
          const style = NODE_COLORS[node.type] || NODE_COLORS.Document;
          const shortLabel =
            node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label;
          const typeLabel = locale === 'fa' ? NODE_TYPE_FA[node.type] || node.type : node.type;

          return (
            <g
              key={node.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectEntityType?.(node.type)}
              className="cursor-pointer transition-opacity hover:opacity-85"
            >
              <rect
                x={-84}
                y={-20}
                width={168}
                height={40}
                rx={6}
                fill={style.fill}
                stroke={style.stroke}
                strokeWidth="1.25"
              />
              <text
                x={0}
                y={-4}
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fill="#64748b"
              >
                {typeLabel}
              </text>
              <text
                x={0}
                y={11}
                textAnchor="middle"
                fontSize="11"
                fontWeight="500"
                fill={style.text}
              >
                {shortLabel}
              </text>
            </g>
          );
        })}

        <g transform={`translate(${cx}, ${cy})`}>
          <rect
            x={-104}
            y={-28}
            width={208}
            height={56}
            rx={8}
            fill={NODE_COLORS.Project.fill}
            stroke={NODE_COLORS.Project.stroke}
            strokeWidth="1.5"
          />
          <text
            x={0}
            y={-6}
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill="#bfdbfe"
          >
            {center.meta || (locale === 'fa' ? 'پروژه' : 'Project')}
          </text>
          <text
            x={0}
            y={12}
            textAnchor="middle"
            fontSize="12.5"
            fontWeight="700"
            fill="#ffffff"
          >
            {center.label.length > 24 ? `${center.label.slice(0, 23)}…` : center.label}
          </text>
        </g>
      </svg>
    </div>
  );
}
