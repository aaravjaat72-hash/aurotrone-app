# MiniMax (Aurotrone plugin)

Bundled MiniMax plugin for both:

- API-key provider setup (`minimax`)
- Token Plan OAuth setup (`minimax-portal`)

## Enable

```bash
aurotrone plugins enable minimax
```

Restart the Gateway after enabling.

```bash
aurotrone gateway restart
```

## Authenticate

OAuth:

```bash
aurotrone models auth login --provider minimax-portal --set-default
```

API key:

```bash
aurotrone setup --wizard --auth-choice minimax-global-api
```

## Notes

- MiniMax OAuth uses a user-code login flow.
- OAuth currently targets the Token Plan path.
