import { Component, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Page } from "./ui";

type Props = { path: string; children: ReactNode };
type State = { path: string; failed: boolean };

/** Each page is its own file, which can be out of reach on bad Wi-Fi or gone after an update. */
class Boundary extends Component<Props, State> {
  state: State = { path: this.props.path, failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  /** Going to another page tries again. */
  static getDerivedStateFromProps(props: Props, state: State) {
    return props.path === state.path ? null : { path: props.path, failed: false };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Page title="Couldn't open this page">
        <p className="mb-4">The app may have been updated, or the connection dropped. Check the connection, then reload.</p>
        <ReloadButton />
      </Page>
    );
  }
}

/** Reloading without a connection would leave the app for the browser's own error page. */
function ReloadButton() {
  const [offline, setOffline] = useState(false);
  async function reload() {
    setOffline(false);
    const there = await fetch("/", { cache: "no-store" }).then((r) => r.ok, () => false);
    if (there) location.reload();
    else setOffline(true);
  }
  return <><Button onClick={() => void reload()}>Reload</Button>{offline && <p role="alert" className="mt-3">Still no connection. Try again in a moment.</p>}</>;
}

/** Shows a way forward instead of a blank screen when a page can't be loaded or drawn. */
export function PageProblem({ children }: { children: ReactNode }) {
  return <Boundary path={useLocation().pathname}>{children}</Boundary>;
}
