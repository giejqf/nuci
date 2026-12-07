# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=samba4
NUCI_APP_TITLE:=NuCI app: Samba 4 Network Shares (SMB/CIFS)
NUCI_APP_DEPENDS:=+samba4-server
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
