# Keep MCP and UCP independent

Claude uses application-specific MCP tools, while the demo client uses negotiated UCP REST. Both translate into shared application behavior; neither adapter calls through the other, and the demo client cannot import middleware business logic. This preserves explicit MCP operation recovery without presenting private fields as UCP standards.
