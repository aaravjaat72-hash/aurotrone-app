# Aurotrone Amazon Bedrock Provider

Official Aurotrone provider plugin for Amazon Bedrock. It adds Bedrock model discovery, text generation, embeddings, and guardrail-aware provider routing for agents that use AWS-hosted models.

Install from Aurotrone:

```bash
aurotrone plugins install @aurotrone/amazon-bedrock-provider
```

Configure AWS credentials and region through your normal Aurotrone credential/profile setup, then select Bedrock models with the `amazon-bedrock/...` provider prefix.
