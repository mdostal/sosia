import type { ModelView } from "../api.ts";

/**
 * Where the twin's data goes, as a picture in words: what stays on this
 * computer, what a question sends to the chosen model, and what others get.
 * Read in order it says the same as it shows; the arrows are only drawn.
 */
export function DataFlow({ model }: { model: ModelView | null }) {
  const to = !model
    ? "None chosen yet, so nothing is sent."
    : !model.online
      ? `${model.model}, on this computer. Nothing leaves it.`
      : model.provider === "heimdall"
        ? `${model.model}, through Heimdall to the company of the plan it picks. It leaves this computer.`
        : `${model.model}, at ${model.to}. It leaves this computer.`;
  return (
    <figure className="flow" aria-labelledby="flow-caption">
      <figcaption id="flow-caption" className="soft">
        Where your twin's data goes
      </figcaption>
      <div className="flow-home">
        <b>On this computer</b>
        <ul>
          <li>Your twin: records, documents, recordings</li>
          <li>Your chats and your own writing</li>
          <li>The model key, readable by you only</li>
        </ul>
        <small className="soft">Nothing here is sent by itself.</small>
      </div>
      <div className="flow-paths">
        <div className="flow-path">
          <p className="flow-arrow">
            <span aria-hidden="true" className="flow-line" />
            When you ask, check a draft or press Read it for me: what the twin finds for it, or that draft or document. Held pieces never.
          </p>
          <div className="flow-out">
            <b>The model you chose</b>
            <small>{to}</small>
          </div>
        </div>
        <div className="flow-path">
          <p className="flow-arrow">
            <span aria-hidden="true" className="flow-line" />
            Only what you said they may see. New pieces are private.
          </p>
          <div className="flow-out">
            <b>Neighbours and agents</b>
            <small>
              <a className="mo-link" href="#/seen">
                Choose who may see what
              </a>
            </small>
          </div>
        </div>
      </div>
    </figure>
  );
}
