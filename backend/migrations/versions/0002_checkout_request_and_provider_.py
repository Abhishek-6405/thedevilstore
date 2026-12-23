"""Checkout request and provider constraints"""
from alembic import op
import sqlalchemy as sa
revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None

def upgrade():
    op.add_column('orders', sa.Column('request_key', sa.String(length=36), nullable=True))
    op.create_unique_constraint('request_key', 'orders', ['request_key'])
    op.create_unique_constraint('provider_order', 'payments', ['provider_order'])

def downgrade():
    op.drop_constraint('provider_order', 'payments', type_='unique')
    op.drop_constraint('request_key', 'orders', type_='unique')
    op.drop_column('orders', 'request_key')
