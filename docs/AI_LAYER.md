# The optional AI layer

The built-in engine handles common wording. For rules it only partly understands, such as "open to those one co-op term away from finishing", the user can ask Claude to read them.

```
detect → classify → [AI reading, optional] → match
```

The AI answers "what does this sentence ask for?". It never answers "does this person qualify?". Matching stays in `scripts/profileMatcher.js`, on the device.

## Privacy

1. **Off by default.** Turning it on needs an API key, a checked consent box and Chrome's own permission prompt for `api.anthropic.com`.
2. **Nothing is sent by itself.** Each request needs a press of **Read with AI**, even on sites with automatic analysis.
3. **Only unclear sentences are sent**, up to 25 at a time, each with its section heading and list introduction. The profile, results, page address and page title are not.
4. **One file does the sending.** `scripts/aiInterpreter.js` doesn't import the profile or storage, and `tests/ai.test.js` enforces that.
5. **Turning it off** deletes the key and removes the permission.

The key is kept in `chrome.storage.local`. It isn't encrypted, but websites and content scripts can't read it. Anyone with access to the Chrome profile on disk could, so set a spending limit on the key.

## Safety

Page text is untrusted, so the reply is too.

- The reply must follow a strict JSON schema, and every value is checked again: known kinds, allowed values, sensible ranges.
- A reading that leaves out any condition the built-in engine recognized is thrown away.
- A reading is rejected if it leaves out a condition the built-in engine did recognize.
- Rules the engine fully understands are never sent and can't be changed by the AI.
- Confidence is capped at 80%, and the breakdown shows a "Read with AI" tag.
- If anything fails, the built-in result stays.

A page could still be worded to mislead the AI. The same page could simply lie in its text, so the original page and the organization behind it remain the authority.

## Technical notes

- Model: `claude-opus-5-6`, low effort, with structured output. Change `MODEL` in `scripts/aiInterpreter.js` to use another.
- Server-side fallback is on: if a safety check declines a request, the API may answer with another Claude model.
- The project has no build step, so it calls the HTTP API directly instead of bundling the SDK.
- Readings are kept in memory while the background worker runs, so a page that updates isn't sent twice.
