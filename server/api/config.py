import os


DB_HOST = 'postgres'
DB_DATABASE = 'culhwch'
DB_USER = 'culhwch'
DB_PASSWORD = 'culhwch'

SERVER_PASSWORD = os.getenv('SERVER_PASSWORD')

LOG_MIN_MIB = 16
LOG_MAX_MIB = 4096
LOG_DEFAULT_MIB = 256
