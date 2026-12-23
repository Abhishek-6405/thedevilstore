"""Lookbooks, recent history precision and restock subscriptions"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql
revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None

def upgrade():
    op.alter_column('recently_viewed_products', 'created_at', existing_type=mysql.DATETIME(),
                    type_=mysql.DATETIME(fsp=6), existing_nullable=False)
    op.create_table('lookbooks',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('slug', sa.String(length=120), nullable=False),
    sa.Column('title', sa.String(length=120), nullable=False),
    sa.Column('description', sa.Text(), nullable=False),
    sa.Column('cover', sa.String(length=500), nullable=False),
    sa.Column('published', sa.Boolean(), nullable=False),
    sa.Column('display_order', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('slug')
    )
    op.create_index('ix_lookbooks_public_order', 'lookbooks', ['published', 'display_order', 'id'], unique=False)
    op.create_table('lookbook_products',
    sa.Column('lookbook_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['lookbook_id'], ['lookbooks.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('lookbook_id', 'product_id')
    )
    op.create_index('ix_lookbook_products_order', 'lookbook_products', ['lookbook_id', 'position'], unique=False)
    op.create_index(op.f('ix_lookbook_products_product_id'), 'lookbook_products', ['product_id'], unique=False)
    op.create_table('restock_subscriptions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=True),
    sa.Column('email', sa.String(length=254), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('variant_id', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('queued_at', sa.DateTime(), nullable=True),
    sa.Column('sent_at', sa.DateTime(), nullable=True),
    sa.Column('delivery_method', sa.String(length=12), nullable=True),
    sa.Column('next_attempt_at', sa.DateTime(), nullable=True),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('active_slot', sa.Integer(), sa.Computed('CASE WHEN sent_at IS NULL THEN 1 ELSE NULL END', ), nullable=True),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['variant_id'], ['product_variants.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('variant_id', 'email', 'active_slot', name='uq_restock_active_variant_email')
    )
    op.create_index('ix_restock_delivery', 'restock_subscriptions', ['sent_at', 'queued_at', 'next_attempt_at'], unique=False)
    op.create_index(op.f('ix_restock_subscriptions_product_id'), 'restock_subscriptions', ['product_id'], unique=False)
    op.create_index(op.f('ix_restock_subscriptions_user_id'), 'restock_subscriptions', ['user_id'], unique=False)
    op.create_index(op.f('ix_restock_subscriptions_variant_id'), 'restock_subscriptions', ['variant_id'], unique=False)

def downgrade():
    op.drop_index(op.f('ix_restock_subscriptions_variant_id'), table_name='restock_subscriptions')
    op.drop_index(op.f('ix_restock_subscriptions_user_id'), table_name='restock_subscriptions')
    op.drop_index(op.f('ix_restock_subscriptions_product_id'), table_name='restock_subscriptions')
    op.drop_index('ix_restock_delivery', table_name='restock_subscriptions')
    op.drop_table('restock_subscriptions')
    op.drop_index(op.f('ix_lookbook_products_product_id'), table_name='lookbook_products')
    op.drop_index('ix_lookbook_products_order', table_name='lookbook_products')
    op.drop_table('lookbook_products')
    op.drop_index('ix_lookbooks_public_order', table_name='lookbooks')
    op.drop_table('lookbooks')
    op.alter_column('recently_viewed_products', 'created_at', existing_type=mysql.DATETIME(fsp=6),
                    type_=mysql.DATETIME(), existing_nullable=False)
