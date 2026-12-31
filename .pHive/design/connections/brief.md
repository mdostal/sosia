# Connections (PANT-4481)

Hive design proposal, one text rendition for the existing Settings page.
Keep the Neighbours link, type, focus rings and press motion. Use one column
at phone width, wrapping long names. No automatic focus changes on refresh.

    Connections
    Asks for you
      Finch 1.2 asks to
      [x] Count skills    “To show your progress”
      [ ] Search          “To find matching skills”
      [Allow selected] [No]
    On this computer
      Reed 2.0                              [Connect]
    Connected
      Kite · Running · Last used today
      Kite can search here. Sosia can count skills there.
      [Pause] [Disconnect]
    Somewhere else
      [Address] [One-time code] [Ask to connect]
      [Let an app on another computer connect]
    Existing manual neighbours, switches, sides and token instructions

## Review and tests

Use our labels and quote untrusted reasons. Label every checkbox, keep
actions keyboard reachable, announce failures and explain empty lists.
Connect requests a skill count from a compatible app. Access here always
requires a separate decision. No scanning or opening a network listener.

Exercise two temporary installs over HTTP, including a late start, denial,
a partial yes, held material, changed ports, pause and immediate revocation.
Use the existing neighbours store and answer path. Keep manual tokens
independent even when names collide. Never give the window a peer key.
Check the rendered page and run scripts/gate-summary before review.
