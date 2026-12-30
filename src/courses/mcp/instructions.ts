/** Sent to every client in the MCP initialize handshake, ahead of the tool list. */
export const COURSE_INSTRUCTIONS =
  'create_course returns the author token for that course; every add_*, update_*, and ' +
  'publish_course call needs it, and no tool can show it again. Courses are not games: nothing ' +
  'on this server has a seat, a clock, or a result, and no tool here plays or reviews one.';
