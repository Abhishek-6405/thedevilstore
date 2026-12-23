"""Launch payment controls"""
from alembic import op
import sqlalchemy as sa
revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None

def upgrade():
    if not op.get_context().as_sql:
        duplicates = op.get_bind().execute(sa.text(
            "SELECT COUNT(*) FROM (SELECT provider_payment FROM payments "
            "WHERE provider_payment IS NOT NULL GROUP BY provider_payment HAVING COUNT(*) > 1) duplicate_ids"
        )).scalar_one()
        if duplicates:
            raise RuntimeError("Resolve duplicate Razorpay payment references before applying migration 0004.")
    op.create_table('payment_events',
    sa.Column('event_id', sa.String(length=120), nullable=False),
    sa.Column('payment_id', sa.Integer(), nullable=False),
    sa.Column('received_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['payment_id'], ['payments.id'], ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('event_id')
    )
    op.create_index(op.f('ix_payment_events_payment_id'), 'payment_events', ['payment_id'], unique=False)
    op.add_column('orders', sa.Column('request_fingerprint', sa.String(length=64), nullable=True))
    op.create_index('ix_orders_pending_created', 'orders', ['status', 'created_at', 'id'], unique=False)
    op.create_unique_constraint('provider_payment', 'payments', ['provider_payment'])
    op.add_column('payments', sa.Column('reconcile_after', sa.DateTime(), nullable=True))

def downgrade():
    op.drop_column('payments', 'reconcile_after')
    op.drop_constraint('provider_payment', 'payments', type_='unique')
    op.drop_index('ix_orders_pending_created', table_name='orders')
    op.drop_column('orders', 'request_fingerprint')
    op.drop_index(op.f('ix_payment_events_payment_id'), table_name='payment_events')
    op.drop_table('payment_events')
