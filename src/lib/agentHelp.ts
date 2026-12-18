import skillDoc from '../../docs/agent-skill/SKILL.md?raw'

/**
 * Agent 连接后 GET /api/agent/help 拿到的自助说明。
 * 直接复用 docs/agent-skill/SKILL.md，避免两处文档漂移。
 */
export function getAgentHelp() {
  return {
    app: 'tizhou',
    name: '题舟',
    protocol: 1,
    format: 'markdown',
    doc: skillDoc,
  }
}
