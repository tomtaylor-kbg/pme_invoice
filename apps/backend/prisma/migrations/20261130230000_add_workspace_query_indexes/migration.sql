CREATE INDEX IF NOT EXISTS "Client_workspaceId_createdAt_idx" ON "Client"("workspaceId", "createdAt");
CREATE INDEX IF NOT EXISTS "Order_workspaceId_operatorId_status_idx" ON "Order"("workspaceId", "operatorId", "status");
CREATE INDEX IF NOT EXISTS "Order_workspaceId_dueDate_idx" ON "Order"("workspaceId", "dueDate");
CREATE INDEX IF NOT EXISTS "Invoice_workspaceId_dueDate_idx" ON "Invoice"("workspaceId", "dueDate");
