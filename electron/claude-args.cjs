// Flags for every headless Claude Code call. Read only; no MCP servers, user hooks or CLAUDE.md files.
// Never add --allowedTools Read: it pre-approves any path. Without it, reads stay inside the temp folder.
function claudeArgs(req, systemFile) {
  const args = [
    "-p", "--output-format", "json", "--system-prompt-file", systemFile, "--model", String(req.model),
    "--tools", "Read", "--strict-mcp-config", "--setting-sources", "project", "--no-session-persistence",
  ];
  if (/opus|fable/.test(req.model)) args.push("--fallback-model", "sonnet");
  return args;
}

module.exports = { claudeArgs };
