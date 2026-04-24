import { Client } from '@notionhq/client';

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_DATABASE_ID;

const STATUS_TO_COL = {
  'Suggested': 'suggested',
  'To Build': 'todo',
  'In Progress': 'progress',
  'Done': 'done',
};
const COL_TO_STATUS = Object.fromEntries(
  Object.entries(STATUS_TO_COL).map(([k, v]) => [v, k])
);

const richText = (rt) => (Array.isArray(rt) ? rt : []).map(r => r.plain_text).join('');

export default async function handler(req, res) {
  if (!process.env.NOTION_TOKEN || !process.env.NOTION_DATABASE_ID) {
    return res.status(500).json({ error: 'Missing NOTION_TOKEN or NOTION_DATABASE_ID' });
  }

  try {
    if (req.method === 'GET') {
      const pages = [];
      let cursor;
      do {
        const resp = await notion.databases.query({
          database_id: DB_ID,
          page_size: 100,
          start_cursor: cursor,
        });
        pages.push(...resp.results);
        cursor = resp.has_more ? resp.next_cursor : undefined;
      } while (cursor);

      const cards = pages.map(p => {
        const props = p.properties || {};
        const statusName = props.Status?.select?.name || 'To Build';
        return {
          id: p.id,
          name: richText(props.Name?.title),
          desc: richText(props.Description?.rich_text),
          priority: props.Priority?.select?.name || 'Medium',
          col: STATUS_TO_COL[statusName] || 'todo',
          spec: richText(props['Project Spec']?.rich_text),
          notionUrl: p.url,
        };
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ cards });
    }

    if (req.method === 'PATCH') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const { id, col } = body;
      if (!id || !col) {
        return res.status(400).json({ error: 'id and col are required' });
      }
      const status = COL_TO_STATUS[col];
      if (!status) {
        return res.status(400).json({ error: `invalid col: ${col}` });
      }
      await notion.pages.update({
        page_id: id,
        properties: {
          Status: { select: { name: status } },
        },
      });
      return res.status(200).json({ ok: true, id, col, status });
    }

    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('roadmap api error:', e);
    return res.status(500).json({ error: e.message || 'Internal error' });
  }
}
