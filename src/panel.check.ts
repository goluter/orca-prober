import { defineCheck } from 'orca/testing'
export default defineCheck({ noWorkspace: { results: { 'workspace.list': { workspaces: [], truncated: false }, 'workspace.readContext': null } } })
