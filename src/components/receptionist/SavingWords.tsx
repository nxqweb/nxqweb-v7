export function SavingWords({ notice, error }: { notice: string; error: string }) {
  return (
    <>
      <div aria-live="polite">{notice ? <div className="auth-success" role="status" data-testid="receptionist-notice">{notice}</div> : null}</div>
      {error ? <div className="auth-error" role="alert" data-testid="receptionist-error">{error}</div> : null}
    </>
  );
}
