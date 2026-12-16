import { Component, type ReactNode } from "react";

/** Without it any drawing error empties the whole page, and the plugin looks as if it does not open (D-151). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { message?: string }> {
  override state: { message?: string } = {};

  static getDerivedStateFromError(error: unknown): { message: string } {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  override render(): ReactNode {
    if (this.state.message === undefined) return this.props.children;
    return <main dir="rtl" role="alert" style={{ padding: 32, fontFamily: "Arial, sans-serif", lineHeight: 1.7 }}>
      <h1>אירעה תקלה במחברת</h1>
      <p>הציורים שכבר נשמרו לא נמחקו. לחצו על הכפתור כדי לטעון את המחברת מחדש.</p>
      <p><button type="button" onClick={() => window.location.reload()}>טעינה מחדש</button></p>
      <p>פרטי התקלה, למפתח: <bdi>{this.state.message}</bdi></p>
    </main>;
  }
}
