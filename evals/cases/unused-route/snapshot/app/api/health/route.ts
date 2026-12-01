function oldStatus() { return "ready"; }

export function GET() { return Response.json({ healthy: true }); }
