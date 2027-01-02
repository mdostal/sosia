// Settings, Who may see it: what others may see, the public copy, the programs beside Sosia, and the owner's other devices.
import { OtherDevices } from "../../parts/OtherDevices.tsx";

export function WhoMaySeeIt() {
  return (
    <div className="set-cols">
      <div className="set-stack">
        <section aria-labelledby="who-may-see">
          <h2 id="who-may-see">Who may see it</h2>
          <small className="soft">What a neighbour, an agent or anybody but you may see. New pieces are private.</small>
          <p>
            <a className="mo-link" href="#/seen">
              Choose who may see what
            </a>
          </p>
        </section>
        <section aria-labelledby="public-copy">
          <h2 id="public-copy">Public copy</h2>
          <small className="soft">A file with only what you made public, for a website. Your twin stays here.</small>
          <p>
            <a className="mo-link" href="#/public">
              Make a public copy
            </a>
          </p>
        </section>
        <section aria-labelledby="neighbours">
          <h2 id="neighbours">Neighbours</h2>
          <small className="soft">Other programs that may ask your twin, such as a job finder or a receptionist. None is needed.</small>
          <p>
            <a className="mo-link" href="#/neighbours">
              Connect other programs
            </a>
          </p>
        </section>
      </div>
      <OtherDevices />
    </div>
  );
}
